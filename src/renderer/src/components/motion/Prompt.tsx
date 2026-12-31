// Where the person writes: words, files, pictures from the clipboard, which agent and which model. Used on the first
// screen and next to the film.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DirectorInfo } from '@shared/motion';
import type { AgentId } from '@shared/types';
import { AGENT, AGENTS } from '../../catalog';
import { Brand, Ic } from '../../icons';
import { attachmentsFrom, type Attachment } from '../../motion/store';
import { useStore } from '../../store';
import { markShelfDragHandled } from '../../shelf';

export interface Choice {
  value: string;
  name: string;
  detail?: string;
  icon?: ReactNode;
  off?: boolean;
}

/** A small menu that opens upwards. */
export function Picker({ value, choices, onPick, title, icon }: { value: string; choices: Choice[]; onPick: (value: string) => void; title: string; icon?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const current = choices.find((one) => one.value === value);
  useEffect(() => {
    if (!open) {
      return;
    }
    const away = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="m-picker" ref={box}>
      <button type="button" title={title} aria-expanded={open} onClick={(event) => { event.stopPropagation(); setOpen(!open); }}>
        {current?.icon ?? icon}
        <span>{current?.name ?? value}</span>
        <Ic name="chevronDown" size={11} />
      </button>
      {open ? (
        <div className="m-picker-menu glass-strong" role="listbox">
          {choices.map((one) => (
            <button
              type="button"
              key={one.value}
              role="option"
              aria-selected={one.value === value}
              className={`${one.value === value ? 'on' : ''} ${one.off ? 'off' : ''}`}
              onClick={(event) => {
                event.stopPropagation();
                setOpen(false);
                if (one.value !== value) {
                  onPick(one.value);
                }
              }}
            >
              {one.icon}
              <span>
                {one.name}
                {one.detail ? <small>{one.detail}</small> : null}
              </span>
              {one.value === value ? <Ic name="check" size={13} /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function AgentPicker({ agent, onPick }: { agent: AgentId; onPick: (agent: AgentId) => void }) {
  const availability = useStore((s) => s.availability);
  return (
    <Picker
      title="Who makes the film"
      value={agent}
      onPick={(value) => onPick(value as AgentId)}
      choices={AGENTS.map((one) => ({
        value: one.id,
        name: one.name,
        icon: <Brand name={one.icon} className="m-brand" />,
        off: availability?.[one.id]?.available === false,
        detail: availability?.[one.id]?.available === false ? 'Not installed' : one.id === 'codex' || one.id === 'antigravity' || one.id === 'grok-build' ? 'Can make pictures too' : undefined,
      }))}
    />
  );
}

/** The model and how hard it thinks, as the agent itself offers them. */
export function ModelPickers({ info, onChoose }: { info: DirectorInfo; onChoose: (id: string, value: string) => void }) {
  return (
    <>
      {info.options
        .filter((option) => option.choices.length > 1)
        .slice(0, 3)
        .map((option) => (
          <Picker key={option.id} title={option.name} value={option.value} choices={option.choices} onPick={(value) => onChoose(option.id, value)} />
        ))}
    </>
  );
}

export function Prompt({
  value,
  onChange,
  onSend,
  onStop,
  attachments,
  onAttach,
  onDetach,
  placeholder,
  going = false,
  chip,
  foot,
  big = false,
  id = 'm-say',
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  attachments: Attachment[];
  onAttach: (list: Attachment[]) => void;
  onDetach: (key: string) => void;
  placeholder: string;
  going?: boolean;
  chip?: ReactNode;
  foot?: ReactNode;
  big?: boolean;
  id?: string;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const most = big ? 240 : 190;

  useLayoutEffect(() => {
    const node = area.current;
    if (node) {
      node.style.height = '0px';
      node.style.height = `${Math.min(most, node.scrollHeight)}px`;
      node.style.overflowY = node.scrollHeight > most ? 'auto' : 'hidden';
    }
  }, [value, most]);

  const ready = Boolean(value.trim() || attachments.length);
  return (
    <div
      className={`composer stacked m-prompt ${big ? 'big' : ''} ${over ? 'over' : ''}`}
      onClick={(event) => (event.target as HTMLElement).closest('button, input, video') || area.current?.focus()}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOver(false);
        }
      }}
      onDrop={(event) => {
        setOver(false);
        if (event.dataTransfer.files.length) {
          event.preventDefault();
          event.stopPropagation();
          onAttach(attachmentsFrom(event.dataTransfer.files));
          markShelfDragHandled();
        }
      }}
    >
      {chip || attachments.length ? (
        <div className="m-attached">
          {chip}
          {attachments.map((one) => (
            <span key={one.key} className="m-file" title={one.path ?? one.name}>
              {one.preview ? <img src={one.preview} alt="" /> : <Ic name={/\.(mp4|mov|webm|mkv|m4v)$/i.test(one.name) ? 'film' : /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(one.name) ? 'music' : 'file'} size={14} />}
              <span>{one.name}</span>
              <button type="button" title="Leave it out" onClick={() => onDetach(one.key)}>
                <Ic name="close" size={11} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <textarea
        id={id}
        ref={area}
        rows={1}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onPaste={(event) => {
          if (event.clipboardData.files.length) {
            event.preventDefault();
            onAttach(attachmentsFrom(event.clipboardData.files));
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (ready) {
              onSend();
            }
          }
        }}
      />
      <div className="m-prompt-bar">
        <button type="button" className="tool-btn" title="Add pictures, footage, sound or a reference video" onClick={() => files.current?.click()}>
          <Ic name="clip" />
        </button>
        <input ref={files} type="file" multiple hidden onChange={(event) => { onAttach(attachmentsFrom(event.target.files ?? [])); event.target.value = ''; }} />
        {foot}
        <span className="grow" />
        {going && !ready ? (
          <button type="button" className="stop-btn" title="Stop" onClick={onStop}>
            <svg width="9" height="9" viewBox="0 0 8 8" aria-hidden="true"><rect width="8" height="8" rx="1.5" fill="currentColor" /></svg>
          </button>
        ) : (
          <button type="button" className="send-btn" title={going ? 'Send it into the work that is going on (Enter)' : 'Send (Enter)'} disabled={!ready} onClick={onSend}>
            <Ic name="arrowUp" size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

export const agentName = (agent: AgentId): string => AGENT[agent]?.name ?? agent;
