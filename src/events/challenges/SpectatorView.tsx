// An onlooker's phone: the shared screen's content, phone-sized and silent.
import type { EventViewProps } from '../types';
import { Screen } from './DisplayView';
import type { ChallengesView } from './types';
import { useClocks } from './useClocks';

export function SpectatorView({ view, serverNow, refresh }: EventViewProps<ChallengesView>) {
  const now = useClocks(view, serverNow, refresh);
  return (
    <div className="ch-spectator" aria-label="Challenges">
      <Screen view={view} now={now} large={false} />
    </div>
  );
}
