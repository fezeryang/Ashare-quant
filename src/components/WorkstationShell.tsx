import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronsLeft, ChevronsRight, Moon, Sparkles, Sun, type LucideIcon,
} from 'lucide-react';
import '../v4-shell.css';
import {MarketFeedStatus} from './MarketFeedStatus';

type Props = {
  active: string;
  spaces: ReadonlyArray<{ id: string; label: string; icon: LucideIcon }>;
  onNavigate: (id: string) => void;
  search: ReactNode;
  context: ReactNode;
  ai: ReactNode;
  aiOpen: boolean;
  onAI: () => void;
  light: boolean;
  onTheme: () => void;
  reverse: boolean;
  onReverse: () => void;
  children: ReactNode;
};

export function WorkstationShell({
  active, spaces, onNavigate, search, context, ai, aiOpen, onAI,
  light, onTheme, reverse, onReverse, children,
}: Props) {
  const [compact, setCompact] = useState(() => localStorage.getItem('v4.rail') === 'compact');
  const nav = useRef<HTMLElement>(null);
  const searchBox = useRef<HTMLDivElement>(null);
  const aiToggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      const input = searchBox.current?.querySelector('input');
      if (!input) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  useEffect(() => {
    nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  const themeLabel = light ? '切换为深色主题' : '切换为浅色主题';
  const colorsLabel = reverse ? '切换为红涨绿跌' : '切换为绿涨红跌';
  const railLabel = compact ? '展开导航文字' : '收起导航文字';
  return (
    <div className="v4" data-theme={light ? 'light' : 'dark'}
      data-colors={reverse ? 'western' : 'cn'} data-compact={compact} data-ai={aiOpen}>
      <header className="v4-top">
        <button type="button" className="v4-brand" aria-label="返回市场指挥台" onClick={() => onNavigate(spaces[0].id)}>
          <svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">
            <path d="M1 17 7 11V26H1zm9-6 6-6v16l-6 5zm9-6 6-5v12l-6 6z" />
          </svg>
          <span>Investment <b>OS</b></span>
        </button>
        <div ref={searchBox} className="v4-search">
          {search}
          <kbd>Ctrl K</kbd>
        </div>
        <div className="v4-context">{context}</div>
        <div className="v4-controls">
          <MarketFeedStatus/>
          <button type="button" onClick={onReverse} aria-label={colorsLabel} title={colorsLabel}>
            <svg viewBox="0 0 20 20" width="18" height="18" strokeWidth="1.9" fill="none"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 16V3L2 7m4-4 4 4" stroke="var(--up)" />
              <path d="M14 4v13l-4-4m4 4 4-4" stroke="var(--down)" />
            </svg>
          </button>
          <button type="button" onClick={onTheme} aria-label={themeLabel} title={themeLabel}>
            {light ? <Moon size={16} /> : <Sun size={17} />}
          </button>
          <button type="button" className="v4-ai-toggle" ref={aiToggle} onClick={onAI}
            aria-expanded={aiOpen} aria-controls="v4-research" aria-label={aiOpen ? '收起 AI 工作区' : '打开 AI 工作区'}>
            <Sparkles size={15} aria-hidden="true" /> AI<span>工作区</span>
          </button>
        </div>
      </header>
      <nav ref={nav} className="v4-rail" aria-label="主工作区导航">
        {spaces.map(({ id, icon: Icon, label }) => (
          <button type="button" key={id} title={label} aria-label={label}
            aria-current={id === active ? 'page' : undefined} onClick={() => onNavigate(id)}>
            <Icon size={19} strokeWidth={1.7} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
        <button type="button" className="v4-collapse" title={railLabel} aria-label={railLabel}
          onClick={() => {
            localStorage.setItem('v4.rail', compact ? 'full' : 'compact');
            setCompact(!compact);
          }}>
          {compact ? <ChevronsRight size={17} /> : <ChevronsLeft size={17} />}
        </button>
      </nav>
      <main className="v4-main" tabIndex={-1}>{children}</main>
      <aside id="v4-research" className="v4-ai" aria-label="AI 工作区" hidden={!aiOpen}
        onKeyDown={event => {
          if (event.key === 'Escape' && !event.defaultPrevented) {
            onAI();
            aiToggle.current?.focus();
          }
        }}>{ai}</aside>
    </div>
  );
}
