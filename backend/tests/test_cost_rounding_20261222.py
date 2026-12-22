"""平均成本四捨五入（#180）：Python 的 round() 遇到 .5 取偶數，252.5 會變 252。"""

import pytest

from app.admissions import ad_roi
from app.meta_ads import service as meta_ads


@pytest.mark.parametrize("ratio", [ad_roi._ratio, meta_ads._ratio])
def test_half_rounds_up(ratio):
    assert (ratio(505, 2), ratio(507, 2), ratio(10, 4), ratio(100, 3)) == (253, 254, 3, 33)
    assert ratio(500, 0) is None
