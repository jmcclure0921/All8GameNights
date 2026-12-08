// Challenges' screens. Its rules live in supabase/functions/_shared/events/challenges/.
import type { ClientEventPlugin } from '../types';
import { ConfigForm } from './ConfigForm';
import { DisplayView } from './DisplayView';
import { HostView } from './HostView';
import { LibraryItemForm } from './LibraryItemForm';
import { PlayerView } from './PlayerView';
import { ResultsView } from './ResultsView';
import { SetupView } from './SetupView';
import { SpectatorView } from './SpectatorView';
import type { ChallengeItem, ChallengesConfig, ChallengesSetup, ChallengesView } from './types';
import './challenges.css';

export const challenges: ClientEventPlugin<
  ChallengesView,
  ChallengesConfig,
  ChallengesSetup,
  ChallengeItem
> = {
  key: 'challenges',
  HostView,
  PlayerView,
  DisplayView,
  SpectatorView,
  ConfigForm,
  SetupView,
  LibraryItemForm,
  ResultsView,
};
