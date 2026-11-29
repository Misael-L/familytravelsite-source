/** Wire contracts shared by collaboration repositories and both view shells. */
export interface ChatReactionUser {
  user_id: number;
  username: string;
}

export interface ChatReaction {
  emoji: string;
  users: ChatReactionUser[];
  count: number;
  selected?: boolean;
}

export interface ChatAttachment {
  id: number | string;
  url: string;
  original_name?: string;
  mime_type?: string;
  privatePath?: string;
  sizeBytes?: number;
}

export interface ChatMessage {
  id: number;
  trip_id: number;
  user_id: number;
  text: string;
  viewer_owned?: boolean;
  reply_to: number | null;
  reply_text?: string | null;
  reply_username?: string | null;
  reply_revision?: number | null;
  username: string;
  avatar: string | null;
  avatar_url: string | null;
  user_avatar?: string | null;
  created_at: string;
  deleted?: number | boolean;
  revision?: number;
  reactions: ChatReaction[];
  attachments?: ChatAttachment[];
  /** Set by the server when the message was shared from an assistant answer. */
  origin?: string | null;
  /** Client-only: set once a delete (own or via WS) has landed. */
  _deleted?: boolean;
}

export interface PollVoter {
  id: number;
  user_id: number;
  username: string;
  avatar: string | null;
  avatar_url: string | null;
}

export interface PollOptionData {
  text: string;
  label: string;
  voters: PollVoter[];
  selected?: boolean;
}

export interface CollabPollData {
  id: number;
  trip_id: number;
  user_id: number;
  question: string;
  options: PollOptionData[];
  multiple_choice: boolean;
  is_closed: boolean;
  deadline: string | null;
  username: string;
  avatar: string | null;
  avatar_url: string | null;
  created_at: string;
  revision?: number;
  total_votes?: number;
  trashed?: boolean;
}

export interface CollabLink {
  id: number;
  title: string;
  url: string;
  pinned: boolean | number;
  revision?: number;
  created_at?: string;
  trashed_at?: string | null;
}

export type RecoveryItem = { id: number; title: string; revision?: number };

export interface ChatUpdatePage {
  messages: ChatMessage[];
  has_more: boolean;
  can_send: boolean;
  changes: ChatMessage[];
  change_cursor: string;
}
export type ChatReadHead = { id: number | null; change: string };

export interface PreviewPollBoard {
  polls: CollabPollData[];
  trash: RecoveryItem[];
  canEdit: boolean;
}
