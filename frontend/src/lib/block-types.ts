// Shared types for interactive lesson blocks (mirrors backend ModuleBlock).

export type BlockType =
  | "text"
  | "reveal_card"
  | "hotspot"
  | "question"
  | "image"
  | "video"
  | "callout";

export interface HotspotRegion {
  x: number; // percent 0-100
  y: number;
  w: number;
  h: number;
  label: string;
  info: string;
}

export interface QuestionOption {
  id: string;
  text: string;
  correct?: boolean; // only present on admin/editor side; stripped for students
  explanation?: string;
}

export interface StudentBlock {
  id: string;
  position: number;
  blockType: BlockType;
  narrationEs: string | null;
  required: boolean;
  completed: boolean;
  payload: Record<string, unknown>;
}

export interface BlocksResponse {
  blocks: StudentBlock[];
  enrollmentId: string | null;
  totalBlocks: number;
  completedBlocks: number;
}

export interface CoachMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
}
