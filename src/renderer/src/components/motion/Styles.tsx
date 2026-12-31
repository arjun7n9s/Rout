// Whole ways of cutting a film, to pick by looking at them: they move when the mouse is on them.
import { useEffect, useRef, useState } from 'react';
import type { Technique } from '@shared/motion';
import { Ic } from '../../icons';
import { complainInMotion } from '../../motion/store';
import { Face } from './Moves';

/** What goes along with the wish, so that the director knows which one it is. */
export const inStyle = (style: Technique): string => `Cut it in the style “${style.title}” (${style.id}).`;

export function StyleStrip({ picked, onPick }: { picked: Technique | null; onPick: (style: Technique | null) => void }) {
  const [styles, setStyles] = useState<Technique[]>([]);
  const [ends, setEnds] = useState({ left: false, right: true });
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void window.rout.motion
      .techniques()
      .then(({ list }) => setStyles(list.filter((one) => one.group === 'style')))
      .catch(complainInMotion);
  }, []);
  const look = () => {
    const node = row.current;
    if (node) {
      setEnds({ left: node.scrollLeft > 8, right: node.scrollLeft + node.clientWidth < node.scrollWidth - 8 });
    }
  };
  useEffect(look, [styles]);
  if (!styles.length) {
    return null;
  }
  const go = (way: number) => row.current?.scrollBy({ left: way * row.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <section className="m-styles">
      <div className="m-home-line">
        <span>Cut it like this</span>
        <small>{picked ? picked.feels : 'Or leave it to Rout'}</small>
      </div>
      <div className={`m-style-row ${ends.left ? 'more-left' : ''} ${ends.right ? 'more-right' : ''}`}>
        <div className="m-style-cards" ref={row} onScroll={look}>
          {styles.map((style) => (
            <button key={style.id} className={`m-style ${picked?.id === style.id ? 'on' : ''}`} title={style.use} aria-pressed={picked?.id === style.id} onClick={() => onPick(picked?.id === style.id ? null : style)}>
              <Face one={style} />
              <b>{style.title}</b>
              {picked?.id === style.id ? <Ic name="check" size={13} /> : null}
            </button>
          ))}
        </div>
        {ends.left ? (
          <button className="m-style-go left" title="Back" onClick={() => go(-1)}>
            <Ic name="chevronDown" size={15} />
          </button>
        ) : null}
        {ends.right ? (
          <button className="m-style-go right" title="More" onClick={() => go(1)}>
            <Ic name="chevronDown" size={15} />
          </button>
        ) : null}
      </div>
    </section>
  );
}
