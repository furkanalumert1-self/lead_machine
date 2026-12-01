export type SignalStatus = "detected" | "not_observed" | "unknown" | "requires_review";
export type DetectionMethod = "script_fingerprint" | "regex" | "keyword" | "html_parser" | "structured_data" | "llm" | "manual" | "provider";

export type Signal = {
  signal_type: string;
  detected_value: string | null;
  status: SignalStatus;
  evidence_snippet: string | null;
  evidence_url: string | null;
  detection_method: DetectionMethod;
  confidence: number; // 0..1
};

export type PageInput = {
  url: string;
  html: string;          // raw HTML incl. <script> tags
  pageType?: string;     // home | about | contact | ...
  httpStatus?: number;
};

export type AnalysisResult = {
  signals: Signal[];
  technologies: string[];
  brand: { value: string | null; confidence: number; candidates: Array<{ source: string; value: string }> };
  category: { value: string | null; confidence: number; scores: Record<string, number>; evidence: string[] };
  /** "thin" = page fetched but too little content to judge (e.g. JS-only shell) */
  pageQuality: "ok" | "thin" | "unreachable";
  followUpUrls: string[];   // candidate pages for a controlled second pass
};
