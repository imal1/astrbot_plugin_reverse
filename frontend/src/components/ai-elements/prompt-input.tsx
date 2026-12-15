// 改自 https://registry.ai-sdk.dev/prompt-input.json (Vercel, Apache-2.0)。
// 仅保留纯文本受控表单、输入法组合与键盘提交逻辑，移除附件和外部上下文。
import { useState, type ComponentProps, type ReactNode } from 'react'
export function PromptInput({ children, onSubmit }: { children: ReactNode; onSubmit: () => void }) {
  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      {children}
    </form>
  )
}
export function PromptInputTextarea(props: ComponentProps<'textarea'>) {
  const [isComposing, setIsComposing] = useState(false)
  return (
    <textarea
      name="message"
      onCompositionStart={() => setIsComposing(true)}
      onCompositionEnd={() => setIsComposing(false)}
      onKeyDown={(e) => {
        if (
          e.key !== 'Enter' ||
          e.shiftKey ||
          isComposing ||
          e.nativeEvent.isComposing ||
          e.keyCode === 229
        )
          return
        e.preventDefault()
        const form = e.currentTarget.form
        if (!form?.querySelector('button[type="submit"]:disabled')) form?.requestSubmit()
      }}
      {...props}
    />
  )
}
