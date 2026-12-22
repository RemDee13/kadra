import { Component, useMemo, type ReactNode } from 'react';
import type { Composition, CompositionMetadata } from '../timeline/composition.ts';
import { FrameContext, SequenceContext } from '../timeline/context.ts';
import type { HoldRegistry } from './holds.ts';
import { MediaModeContext, SERVER_MEDIA, type MediaMode } from './media-mode.ts';
import { SoundContext, type SoundRegistry } from './sounds.ts';
import { HoldContext } from './use-hold.ts';

export interface FrameRootProps<P extends object> {
  composition: Composition<P>;
  props: P;
  /** Already resolved with composition.resolveMetadata(props). */
  metadata: CompositionMetadata;
  frame: number;
  holds: HoldRegistry;
  /** Where `<Audio>` and `<Video>` report their sound; without one they report nothing. */
  sounds?: SoundRegistry | undefined;
  /** Where `<Video>` gets its frames. Default: from ffmpeg on the server. */
  media?: MediaMode | undefined;
  onError: (error: Error) => void;
}

/** The composition at one frame, with everything its hooks need. */
export function FrameRoot<P extends object>({
  composition,
  props,
  metadata,
  frame,
  holds,
  sounds,
  media = SERVER_MEDIA,
  onError,
}: FrameRootProps<P>) {
  assertFrameInRange(composition.id, metadata, frame);
  const state = useMemo(
    () => ({ compositionId: composition.id, metadata, frame }),
    [composition.id, metadata, frame],
  );
  const range = useMemo(
    () => ({ start: 0, end: metadata.durationInFrames }),
    [metadata.durationInFrames],
  );
  return (
    <HoldContext value={holds}>
      <MediaModeContext value={media}>
        <SoundContext value={sounds ?? null}>
          <FrameContext value={state}>
            <SequenceContext value={range}>
              <div
                style={{
                  position: 'relative',
                  width: metadata.width,
                  height: metadata.height,
                  overflow: 'hidden',
                }}
              >
                <FrameErrorBoundary compositionId={composition.id} frame={frame} onError={onError}>
                  {composition.render(props)}
                </FrameErrorBoundary>
              </div>
            </SequenceContext>
          </FrameContext>
        </SoundContext>
      </MediaModeContext>
    </HoldContext>
  );
}

export function assertFrameInRange(
  compositionId: string,
  metadata: CompositionMetadata,
  frame: number,
): void {
  if (!Number.isInteger(frame) || frame < 0 || frame >= metadata.durationInFrames) {
    throw new RangeError(
      `Composition "${compositionId}" has frames 0…${String(metadata.durationInFrames - 1)}, ` +
        `got ${String(frame)}`,
    );
  }
}

export function frameError(compositionId: string, frame: number, error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`Composition "${compositionId}", frame ${String(frame)}: ${message}`, {
    cause: error,
  });
}

interface BoundaryProps {
  compositionId: string;
  frame: number;
  onError: (error: Error) => void;
  children: ReactNode;
}

interface BoundaryState {
  failed: boolean;
  frame: number;
}

// The preview moves between frames on one page, so a failed frame must not block the next.
class FrameErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failed: false, frame: this.props.frame };

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: BoundaryProps,
    state: BoundaryState,
  ): Partial<BoundaryState> | null {
    return props.frame === state.frame ? null : { failed: false, frame: props.frame };
  }

  override componentDidCatch(error: unknown): void {
    this.props.onError(frameError(this.props.compositionId, this.props.frame, error));
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
