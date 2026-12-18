import type { Link } from './components/Doc';

export type ExpRow = { id: number; code: string; title: string; status: string; date: string; links: number; preview: string };
export type FindingRow = { id: number; title: string; date: string; tags: string; experiment_id: number | null; experiment_code: string | null; preview: string };
export type PaperRow = { id: number; title: string; venue: string; year: string; status: string; tags: string; words: number; preview: string };
export type Bookmark = { id: number; url: string; title: string; category: string; note: string; created_at: string };
export type ConceptCardRow = { id: number; title: string; summary: string; category: string; created_at: string; updated_at: string; preview: string; words: number };
export type Idea = { id: number; text: string; date: string };

export type Experiment = { id: number; code: string; title: string; status: string; date: string; details_md: string; results_md: string; links: Link[] };
export type Paper = {
  id: number; title: string; venue: string; year: string; status: string; tags: string; links: Link[];
  sections: PaperSection[];
};
export type PaperSection = { id: string; title: string; body: string };
export type Finding = { id: number; title: string; body_md: string; experiment_id: number | null; tags: string; date: string; links: Link[] };

export const PAPER_STATUS: Record<string, string> = { toread: 'To read', reading: 'Reading', read: 'Read' };
export const EXP_STATUS = ['planned', 'running', 'done', 'parked'];
export type ConceptCard = { id: number; title: string; summary: string; category: string; body_md: string; created_at: string; updated_at: string; links: Link[] };
export type NoteRow = { id: number; title: string; created_at: string; updated_at: string; preview: string; words: number };
export type Note = { id: number; title: string; body_md: string; created_at: string; updated_at: string; links: Link[] };

export type SheetColumn = { id: string; name: string; width?: number };
export type SheetRow = { id: number; paper: string; cells: Record<string, string>; position: number };
export type Sheet = { id: number; name: string; columns: SheetColumn[]; rows: SheetRow[] };
export type SheetTab = { id: number; name: string; position: number };

export type Todo = { id: number; text: string; due: string; done: boolean; done_at: string | null; created_at: string };

export type HourEntry = { id: number; date: string; minutes: number; worked_on: string; learned: string; created_at: string };
export type HourWork = { experiments: number; findings: number; papers: number; concepts: number; notes: number; ideas: number; tasks: number };
export type HourMilestone = { hours: number; reached: string | null; start: string | null; sessions: number; minutesIn?: number; work: HourWork | null; reflection: string };
export type HoursData = { step: number; totalMinutes: number; entries: HourEntry[]; milestones: HourMilestone[]; current: HourMilestone };
