import { useEffect, useRef, type FormEvent, type RefObject } from 'react';
import { ArrowRight, X } from 'lucide-react';

interface HeroProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  isModalOpen: boolean;
  searchInputRef?: RefObject<HTMLInputElement | null>;
}

export function Hero({
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  isModalOpen,
  searchInputRef,
}: HeroProps) {
  const internalRef = useRef<HTMLInputElement>(null);
  const inputRef = searchInputRef ?? internalRef;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isModalOpen) return;
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      if (isEditable) return;

      event.preventDefault();
      inputRef.current?.focus();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSearchSubmit();
  };

  return (
    <section className="w-full max-w-[1440px] mx-auto px-6 md:px-12 lg:px-16 pt-14 pb-12 sm:pt-20 sm:pb-16 flex flex-col items-center text-center">
      <h1 className="text-[30px] sm:text-[40px] font-medium leading-[1.15] tracking-[-0.025em] text-[#F2F2F2] max-w-[560px]">
        For the love of
        <br />
        beautifully edited videos
      </h1>

      <p className="mt-3 text-[14px] sm:text-[15px] text-[#8A8A8A] leading-relaxed">
        Every effect, named and explained.
      </p>

      <form
        onSubmit={handleSubmit}
        role="search"
        aria-label="Filter effects by title or effect name"
        className="mt-7 w-full max-w-[380px]"
      >
        <div className="flex items-center h-11 rounded-full border border-[#1C1C1C] bg-[#0B0B0B] pl-4 pr-1.5 focus-within:border-[#3A3A3A] transition-colors">
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search effects, creators, or tools"
            aria-label="Search effects, creators, or tools"
            className="w-full bg-transparent text-[13px] text-[#F2F2F2] placeholder:text-[#8A8A8A] focus:outline-none"
          />

          {searchQuery ? (
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="p-2 text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : (
            <span
              aria-hidden="true"
              className="hidden sm:inline-block text-[11px] text-[#5C5C5C] mr-1.5 select-none shrink-0"
            >
              /
            </span>
          )}

          <button
            type="submit"
            aria-label="Search effects"
            className="h-8 w-8 rounded-full flex items-center justify-center text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors cursor-pointer shrink-0"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}
