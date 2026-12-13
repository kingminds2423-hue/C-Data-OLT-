import React, { useEffect, useId, useState } from 'react';
import { Check, Tag } from 'lucide-react';
import { OltPort } from '../types/olt';

interface PortAliasBarProps {
  port: OltPort;
  onSaveAlias: (portId: string, alias: string) => void;
}

export const PortAliasBar: React.FC<PortAliasBarProps> = ({ port, onSaveAlias }) => {
  const inputId = useId();
  const committedAlias = port.alias ?? '';
  const [draft, setDraft] = useState<string>(committedAlias);
  const [justSaved, setJustSaved] = useState<boolean>(false);

  useEffect(() => {
    setDraft(committedAlias);
  }, [committedAlias, port.id]);

  const trimmedDraft = draft.trim();
  const isDirty = trimmedDraft !== committedAlias.trim();

  const commitAlias = () => {
    if (!isDirty) return;
    onSaveAlias(port.id, trimmedDraft);
    setDraft(trimmedDraft);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1600);
  };

  return (
    <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D0926] border border-[#28205C] focus-within:border-cyan-400/70 transition-colors">
      <label
        htmlFor={inputId}
        className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wide text-[#9E97C8] shrink-0 cursor-pointer"
      >
        <Tag className="w-2.5 h-2.5 text-cyan-400" />
        <span>Alias</span>
      </label>
      <input
        id={inputId}
        type="text"
        value={draft}
        maxLength={48}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitAlias}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitAlias();
            (e.currentTarget as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setDraft(committedAlias);
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        placeholder={`${port.label} label...`}
        aria-label={`Alias for ${port.id}`}
        className="min-w-0 flex-1 bg-transparent text-[11px] font-medium text-white placeholder-[#686099] focus:outline-none truncate"
      />
      {isDirty ? (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={commitAlias}
          className="px-1.5 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-semibold shrink-0 cursor-pointer transition-colors"
        >
          Save
        </button>
      ) : justSaved ? (
        <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-emerald-300 shrink-0">
          <Check className="w-2.5 h-2.5" />
          <span>Saved</span>
        </span>
      ) : null}
    </div>
  );
};
