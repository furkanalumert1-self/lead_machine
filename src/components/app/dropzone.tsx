"use client";
import * as React from "react";
import { UploadCloud, FileSpreadsheet, X } from "lucide-react";
import { cn } from "@/lib/utils";

const MAX = 25 * 1024 * 1024;

/** Drag-and-drop file input that still posts as a normal <input type=file> inside a server-action form. */
export function Dropzone({ name, accept = ".csv,.xlsx,.xls,.txt" }: { name: string; accept?: string }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [over, setOver] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const take = (f: File | undefined | null) => {
    setErr(null);
    if (!f) return;
    const ok = accept.split(",").some((ext) => f.name.toLowerCase().endsWith(ext.trim()));
    if (!ok) return setErr("Desteklenmeyen dosya türü. CSV veya XLSX yükle.");
    if (f.size > MAX) return setErr("Dosya 25 MB sınırını aşıyor.");
    setFile(f);
    if (input.current) { const dt = new DataTransfer(); dt.items.add(f); input.current.files = dt.files; }
  };
  return (
    <div>
      <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files?.[0]); }}
        className={cn("flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[16px] border-2 border-dashed px-6 py-10 text-center transition-colors",
          over ? "border-primary bg-accent-soft/60" : "border-border bg-muted/30 hover:border-accent hover:bg-accent-soft/30")}>
        <input ref={input} name={name} type="file" accept={accept} required className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
        {file ? (
          <span className="flex items-center gap-3 rounded-[12px] border border-border bg-card px-4 py-3 text-left">
            <FileSpreadsheet size={22} className="text-primary" />
            <span><span className="block text-[13px] font-semibold">{file.name}</span><span className="block text-xs text-muted-foreground tabular">{(file.size / 1024).toFixed(0)} KB</span></span>
            <button type="button" aria-label="Dosyayı kaldır" onClick={(e) => { e.preventDefault(); setFile(null); if (input.current) input.current.value = ""; }} className="rounded p-1 text-muted-foreground hover:bg-muted"><X size={15} /></button>
          </span>
        ) : (<>
          <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-accent-foreground"><UploadCloud size={22} /></span>
          <span className="text-[14px] font-semibold">Dosyayı buraya sürükle veya seç</span>
          <span className="text-xs text-muted-foreground">CSV veya XLSX · en fazla 25 MB · LeadMash exportu veya herhangi bir liste</span>
        </>)}
      </label>
      {err && <p role="alert" className="mt-2 text-xs text-destructive">{err}</p>}
    </div>
  );
}
