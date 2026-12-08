// An onlooker's phone: the shared screen's content, phone-sized and silent.
import type { EventViewProps } from '../types';
import { Screen } from './DisplayView';
import { withLive } from './shared';
import type { QuizView } from './types';
import { useWake } from './useWake';

export function SpectatorView({
  view: loaded,
  live,
  participants,
  serverNow,
  refresh,
}: EventViewProps<QuizView>) {
  const view = withLive(loaded, live);
  useWake(refresh, false);
  return (
    <div className="quiz-spectator" aria-label="Quiz Board">
      <Screen view={view} participants={participants} serverNow={serverNow} large={false} />
    </div>
  );
}
