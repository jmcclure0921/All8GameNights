// Quiz Board's screens. Its rules live in supabase/functions/_shared/events/quiz-board/.
import type { ClientEventPlugin } from '../types';
import { ConfigForm } from './ConfigForm';
import { DisplayView } from './DisplayView';
import { HostView } from './HostView';
import { LibraryItemForm, LibraryView } from './LibraryItemForm';
import { PlayerView } from './PlayerView';
import { ResultsView } from './ResultsView';
import { SetupView } from './SetupView';
import { SpectatorView } from './SpectatorView';
import type { QuizConfig, QuizItem, QuizSetup, QuizView } from './types';
import './quiz-board.css';

export const quizBoard: ClientEventPlugin<QuizView, QuizConfig, QuizSetup, QuizItem> = {
  key: 'quiz-board',
  HostView,
  PlayerView,
  DisplayView,
  SpectatorView,
  ConfigForm,
  SetupView,
  LibraryItemForm,
  LibraryView,
  ResultsView,
};
