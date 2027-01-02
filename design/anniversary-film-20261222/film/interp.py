"""RIFE 4.26 補幀：光流和遮罩用半解析度算，再放大去搬原解析度的影格。
比整張全解析度算快三倍多；這兩支原片的實際細節本來就只有 4K 的一半，光流精度夠，大動作（甩馬尾、揮手）反而比較不會留殘影。
網路結構沿用 ../../anniversary-film-20261110/scripts/rife.py（自己重寫的版本，權重只載入張量）。"""
import os
import sys

import numpy as np
import torch
import torch.nn.functional as F

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'anniversary-film-20261110', 'scripts'))
import rife as _r  # noqa: E402


SCALE = float(os.environ.get('FLOW_SCALE', '.5'))


class Interp:
    def __init__(self):
        self.net = _r.Rife().net

    @staticmethod
    def _t(a):
        return torch.from_numpy(np.array(a)).permute(2, 0, 1).float().unsqueeze(0) / 255.0

    def _flow(self, a, b, t):
        n = self.net
        ts = a[:, :1] * 0 + t
        f0, f1 = n.encode(a), n.encode(b)
        flow = mask = feat = None
        w0, w1 = a, b
        for i, blk in enumerate([n.block0, n.block1, n.block2, n.block3, n.block4]):
            sc = [16, 8, 4, 2, 1][i]
            if flow is None:
                flow, mask, feat = blk(torch.cat((a, b, f0, f1, ts), 1), None, scale=sc)
            else:
                wf0, wf1 = _r.warp(f0, flow[:, :2]), _r.warp(f1, flow[:, 2:4])
                fd, mask, feat = blk(torch.cat((w0, w1, wf0, wf1, ts, mask, feat), 1), flow, scale=sc)
                flow = flow + fd
            if i < 4:
                w0, w1 = _r.warp(a, flow[:, :2]), _r.warp(b, flow[:, 2:4])
        return flow, mask

    def __call__(self, img0, img1, t):
        """光流在 SCALE 倍的解析度上算（預設 0.5），再放大回來搬原解析度的影格"""
        h, w = img0.shape[:2]
        A, B = self._t(img0), self._t(img1)
        q = SCALE
        lh, lw = ((round(h * q) - 1) // 64 + 1) * 64, ((round(w * q) - 1) // 64 + 1) * 64       # 小圖要是 64 的倍數
        ph, pw = max(h, round(lh / q)), max(w, round(lw / q))
        A, B = F.pad(A, (0, pw - w, 0, ph - h), mode='replicate'), F.pad(B, (0, pw - w, 0, ph - h), mode='replicate')
        k = (id(img0), id(img1), q)
        if getattr(self, '_k', None) != k:                                        # 同一對影格補好幾張：縮圖只算一次
            self._ab = F.interpolate(A, size=(lh, lw), mode='area'), F.interpolate(B, size=(lh, lw), mode='area')
            self._k = k
        flow, mask = self._flow(*self._ab, t)
        flow = F.interpolate(flow, size=(ph, pw), mode='bilinear', align_corners=False)
        flow = flow * torch.tensor([pw / lw, ph / lh, pw / lw, ph / lh]).view(1, 4, 1, 1)
        m = torch.sigmoid(F.interpolate(mask, size=(ph, pw), mode='bilinear', align_corners=False))
        out = _r.warp(A, flow[:, :2]) * m + _r.warp(B, flow[:, 2:4]) * (1 - m)
        return (out[0, :, :h, :w].clamp(0, 1).permute(1, 2, 0).numpy() * 255 + .5).astype(np.uint8)
