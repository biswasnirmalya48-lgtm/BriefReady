export type RequirementStatus = 'confirmed' | 'unclear' | 'missing';

export type QuestionPriority = 'high' | 'medium' | 'low';

export type DeliverableStatus = 'confirmed' | 'to_confirm';

export interface RequirementItem {
  id: string;
  title: string;
  status: RequirementStatus;
  category: string;
  evidence: string | null;
  note: string;
  evidenceVerified: boolean;
}

export interface DeliverableItem {
  id: string;
  label: string;
  status: DeliverableStatus;
  checked: boolean;
}

export interface ClientQuestion {
  id: string;
  question: string;
  priority: QuestionPriority;
  reason: string;
  resolved: boolean;
}

export interface ProjectBrief {
  id: string;
  title: string;
  summary: string;
  sourceText: string;
  requirements: RequirementItem[];
  deliverables: DeliverableItem[];
  questions: ClientQuestion[];
  createdAt: string;
  updatedAt: string;
}

export type AppView = 'workspace' | 'saved' | 'how-it-works' | 'email';
export type WorkbenchTab = 'requirements' | 'deliverables' | 'questions';
