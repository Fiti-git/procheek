// Shared types for interactive lesson blocks (mirrors backend ModuleBlock).

export type BlockType =
  | "text"
  | "reveal_card"
  | "hotspot"
  | "question"
  | "ordering"
  | "flashcard_deck"
  | "matching"
  | "scenario"
  | "find_hazards"
  | "sorting"
  | "fill_blank"
  | "label_diagram"
  | "slider"
  | "interactive_video"
  | "image"
  | "video"
  | "callout";

export interface LabelTarget {
  id: string;
  x: number;
  y: number;
}

export interface DragLabel {
  id: string;
  text: string;
}

export interface VideoCheckpoint {
  id: string;
  atSeconds: number;
  prompt: string;
  options: QuestionOption[];
}

export interface HazardRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export interface SortBucket {
  id: string;
  label: string;
}

export interface SortItem {
  id: string;
  text: string;
}

export interface FillSegment {
  text?: string;
  blankId?: string;
}

export interface FillBlank {
  id: string;
  options?: string[];
}

export interface MatchingColumnItem {
  id: string;
  text: string;
}

export interface ScenarioOption {
  id: string;
  text: string;
  feedback?: string;
  next?: string | null; // next step id, or null/absent = terminal
  outcome?: "good" | "bad";
}

export interface ScenarioStep {
  id: string;
  text: string;
  options: ScenarioOption[];
}

export interface OrderingItem {
  id: string;
  text: string;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
}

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
