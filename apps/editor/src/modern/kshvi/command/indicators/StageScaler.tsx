import { useMemo, useRef, type CSSProperties, type JSX, type ReactNode } from 'react';
import { useElementSize } from './use-element-size';

const STAGE_WIDTH = 1920;
const STAGE_HEIGHT = 1080;

export function StageScaler(props: Readonly<{ children: ReactNode }>): JSX.Element {
  const outerRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(outerRef);
  const scale = useMemo(
    () => Math.min(size.width / STAGE_WIDTH, size.height / STAGE_HEIGHT),
    [size.height, size.width],
  );

  const innerStyle: CSSProperties = {
    width: STAGE_WIDTH,
    height: STAGE_HEIGHT,
    transform: `scale(${scale})`,
    transformOrigin: 'top left',
  };

  const frameStyle: CSSProperties = {
    width: STAGE_WIDTH * scale,
    height: STAGE_HEIGHT * scale,
  };

  return (
    <div ref={outerRef} className="ind-scaler">
      <div className="ind-scaler__frame" style={frameStyle}>
        <div className="ind-scaler__stage" style={innerStyle}>
          {props.children}
        </div>
      </div>
    </div>
  );
}