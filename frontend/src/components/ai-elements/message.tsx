// 改自 https://registry.ai-sdk.dev/message.json (Vercel, Apache-2.0)。
// 限制为两种试聊角色，使用管理页样式，移除富文本、分支和附件。
import type { HTMLAttributes } from "react";

export type MessageProps = HTMLAttributes<HTMLDivElement> & {
  from: "user" | "assistant";
};

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div
    className={[from === "user" ? "is-user" : "is-assistant", className].join(" ")}
    {...props}
  />
);

export type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageContent = ({
  children,
  className,
  ...props
}: MessageContentProps) => (
  <div
    className={className}
    {...props}
  >
    {children}
  </div>
);
