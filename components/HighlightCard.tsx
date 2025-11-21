import React from 'react';
import { Highlight } from '../types';
import { Sparkles, User, X } from 'lucide-react';

interface HighlightCardProps {
  highlight: Highlight;
  onRemove: (id: string) => void;
}

export const HighlightCard: React.FC<HighlightCardProps> = ({ highlight, onRemove }) => {
  return (
    <div className="group relative bg-white p-3 rounded-xl border border-slate-100 shadow-sm hover:shadow-md transition-all duration-200 mb-3 animate-in fade-in slide-in-from-right-4">
      <div className="flex items-start gap-2">
        <div className={`mt-0.5 flex-shrink-0 ${highlight.sourceRole === 'model' ? 'text-emerald-500' : 'text-blue-500'}`}>
          {highlight.sourceRole === 'model' ? <Sparkles size={14} /> : <User size={14} />}
        </div>
        <p className="text-sm text-slate-700 italic leading-snug">
          "{highlight.text}"
        </p>
      </div>
      
      <button 
        onClick={() => onRemove(highlight.id)}
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-opacity"
        aria-label="Remove highlight"
      >
        <X size={14} />
      </button>
      
      <div className="mt-2 flex justify-end">
         <span className="text-[10px] text-slate-400 uppercase font-semibold tracking-wider">
           {highlight.type}
         </span>
      </div>
    </div>
  );
};
