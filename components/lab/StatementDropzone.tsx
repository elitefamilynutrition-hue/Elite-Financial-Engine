'use client';

import { useRef, useState } from 'react';

export default function StatementDropzone({
  disabled,
  targetLabel,
  onFile,
}: {
  disabled?: boolean;
  targetLabel: string;
  onFile: (file: File) => Promise<void>;
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const takeFile = async (file: File | undefined) => {
    if (!file || disabled) return;
    const validTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type) && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Upload a PDF, JPG, PNG, or WEBP statement.');
      return;
    }
    setErrorMsg(null);
    await onFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-2">
      <div
        className={`relative border-2 border-dashed rounded-xl p-6 text-center transition-all duration-200 ease-in-out ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        } ${
          isDragging
            ? 'border-indigo-500 bg-indigo-500/10'
            : 'border-zinc-700 bg-zinc-900/50 hover:border-zinc-500 hover:bg-zinc-800/50'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void takeFile(e.dataTransfer.files?.[0]);
        }}
        onClick={() => !disabled && fileInputRef.current?.click()}
      >
        <input
          type="file"
          ref={fileInputRef}
          accept=".pdf,image/jpeg,image/png,image/webp"
          className="hidden"
          disabled={disabled}
          onChange={(e) => void takeFile(e.target.files?.[0])}
        />
        <div className="space-y-2 pointer-events-none">
          <p className="text-sm font-semibold text-zinc-200">Drag & drop a 401(k) or brokerage statement</p>
          <p className="text-xs text-zinc-500">
            Target: {targetLabel}. OCR extracts funds first. Confirm every row before anything is scored.
            Investment Engine will not invent a mix.
          </p>
        </div>
      </div>
      {errorMsg && <p className="text-xs text-rose-300">{errorMsg}</p>}
    </div>
  );
}
