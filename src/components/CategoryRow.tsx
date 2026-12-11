import { motion, useReducedMotion } from 'motion/react';
import type { SectionName } from '../types';

interface CategoryRowProps {
  sections: SectionName[];
  activeSection: SectionName;
  onSelectSection: (section: SectionName) => void;
}

export function CategoryRow({
  sections,
  activeSection,
  onSelectSection,
}: CategoryRowProps) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <div className="sticky top-0 z-30 w-full bg-black py-3 mb-3">
      <div className="w-full max-w-[1440px] mx-auto px-6 md:px-12 lg:px-16">
        <nav
          aria-label="Gallery sections"
          className="flex items-center gap-6 overflow-x-auto no-scrollbar py-1"
        >
          {sections.map((section) => {
            const isActive = section === activeSection;
            return (
              <button
                key={section}
                type="button"
                onClick={() => onSelectSection(section)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-1 text-[13px] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                  isActive
                    ? 'text-[#F2F2F2]'
                    : 'text-[#8A8A8A] hover:text-[#CCCCCC]'
                }`}
              >
                {section}
                {isActive && (
                  <motion.span
                    layoutId="section-tab-underline"
                    transition={
                      shouldReduceMotion
                        ? { duration: 0.01 }
                        : { type: 'spring', stiffness: 420, damping: 36 }
                    }
                    className="absolute left-0 right-0 bottom-0 h-px bg-[#F2F2F2]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
