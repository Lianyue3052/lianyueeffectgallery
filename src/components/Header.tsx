import { Scissors } from 'lucide-react';

interface HeaderProps {
  onScrollTop: () => void;
  onOpenAbout: () => void;
}

export function Header({ onScrollTop, onOpenAbout }: HeaderProps) {
  return (
    <header className="w-full max-w-[1440px] mx-auto px-6 md:px-12 lg:px-16 pt-5 pb-3">
      <div className="grid grid-cols-3 items-center gap-4 h-9">
        {/* Left: empty spacer to keep Scissors centered */}
        <div aria-hidden="true" />

        {/* Center: small Scissors icon-only logo */}
        <div className="justify-self-center">
          <button
            type="button"
            onClick={onScrollTop}
            aria-label="Home"
            className="p-1.5 text-[#F2F2F2] hover:opacity-80 transition-opacity cursor-pointer flex items-center justify-center rounded-[4px]"
          >
            <Scissors size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {/* Right: TikTok and About */}
        <div className="flex items-center gap-6 justify-self-end text-[13px]">
          <a
            href="https://www.tiktok.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors duration-150 whitespace-nowrap shrink-0"
          >
            TikTok
          </a>
          <button
            type="button"
            onClick={onOpenAbout}
            className="text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            About
          </button>
        </div>
      </div>
    </header>
  );
}
