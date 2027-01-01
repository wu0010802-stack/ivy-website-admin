// 取消預約確認框的內容：說明下面多一組「誰要取消」。沒選不能送出，因為給家長的信與取消原因統計都照這一項寫。
import { h, type Ref, type VNode } from 'vue'
import { ElRadio, ElRadioGroup } from 'element-plus'

export type CancelAskedBy = 'parent' | 'school'

export function cancelMessage(text: string, asked: Ref<CancelAskedBy | null>, missing: Ref<boolean>): VNode {
  return h('div', { class: 'cancel-box' }, [
    h('p', null, text),
    h('fieldset', { class: 'cancel-box__asked' }, [
      h('legend', null, '誰要取消？'),
      h(ElRadioGroup, {
        'modelValue': asked.value ?? undefined,
        'aria-label': '誰要取消',
        'onUpdate:modelValue': (value: unknown) => { asked.value = value as CancelAskedBy; missing.value = false },
      }, () => [
        h(ElRadio, { value: 'parent' }, () => '家長要求取消'),
        h(ElRadio, { value: 'school' }, () => '園方取消'),
      ]),
      h('p', { class: 'cancel-box__error', role: 'alert' }, missing.value ? '請選是家長要求還是園方取消，信件與統計會照這裡寫。' : ''),
    ]),
  ])
}
