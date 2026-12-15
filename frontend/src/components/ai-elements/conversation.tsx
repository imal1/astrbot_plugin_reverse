// 改自 https://registry.ai-sdk.dev/conversation.json (Vercel, Apache-2.0)。
// 仅保留会话容器和自动滚动，改用管理页样式。
import type { ComponentProps } from "react";
import { StickToBottom } from "use-stick-to-bottom";

export type ConversationProps = ComponentProps<typeof StickToBottom>;

export const Conversation = ({ className, ...props }: ConversationProps) => (
  <StickToBottom
    className={className}
    initial="smooth"
    resize="smooth"
    role="log"
    {...props}
  />
);

export type ConversationContentProps = ComponentProps<
  typeof StickToBottom.Content
>;

export const ConversationContent = ({
  className,
  ...props
}: ConversationContentProps) => (
  <StickToBottom.Content
    className={className}
    {...props}
  />
);
