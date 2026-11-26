import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { IncidentQueueScreen } from '../src/screens/IncidentQueueScreen';
import { alertFeed } from '../src/services/alertFeed';
import { incidentApi } from '../src/services/incidentApi';
import { useQueue } from '../src/context/QueueContext';

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  incidentApi.reset();
  alertFeed.reset();
  useQueue.setState({ incidents: incidentApi.getSeedIncidents(), bookmarkedIds: [], query: '', severity: 'ALL', bookmarkedOnly: false, isLoading: false, liveAlertCount: 0, expandedId: null, notes: {}, actionError: null, pendingAcks: [] });
});

afterEach(async () => {
  await cleanup();
  alertFeed.reset();
  incidentApi.reset();
  jest.useRealTimers();
});

describe('IncidentQueueScreen', () => {
  test('renders the seeded incident queue and search input', async () => {
    await render(<IncidentQueueScreen />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });

    expect(screen.getByTestId('search-input')).toBeOnTheScreen();
    expect(screen.getByTestId('incident-row-INC-001')).toBeOnTheScreen();
    expect(screen.getByText('Payment webhook timeouts')).toBeOnTheScreen();
    expect(screen.getByTestId('severity-filter-P1')).toBeOnTheScreen();
  });

  test('filters incidents by search query and severity', async () => {
    await render(<IncidentQueueScreen />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });

    await fireEvent.changeText(screen.getByTestId('search-input'), 'payment');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });

    expect(screen.getByTestId('incident-row-INC-001')).toBeOnTheScreen();
    expect(screen.queryByTestId('incident-row-INC-002')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('search-input'), 'does-not-match');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });

    expect(screen.getByText('No matching incidents')).toBeOnTheScreen();
  });

  test('keeps the latest search when requests resolve out of order', async () => {
    await render(<IncidentQueueScreen />);
    await act(async () => { await jest.advanceTimersByTimeAsync(100); });
    await fireEvent.changeText(screen.getByTestId('search-input'), 'pa');
    await fireEvent.changeText(screen.getByTestId('search-input'), 'payment');
    await act(async () => { await jest.advanceTimersByTimeAsync(400); });
    expect(screen.getByTestId('incident-row-INC-001')).toBeOnTheScreen();
    expect(screen.queryByTestId('incident-row-INC-002')).toBeNull();
  });

  test('keeps query and severity filters after app resume', async () => {
    await render(<IncidentQueueScreen />);
    await act(async () => { await jest.advanceTimersByTimeAsync(100); });
    await fireEvent.changeText(screen.getByTestId('search-input'), 'payment');
    await fireEvent.press(screen.getByTestId('severity-filter-P1'));
    await act(async () => { await jest.advanceTimersByTimeAsync(100); });
    await act(async () => {
      useQueue.getState().refresh();
      await jest.advanceTimersByTimeAsync(100);
    });
    expect((screen.getByTestId('search-input') as any).props.value).toBe('payment');
    expect(screen.getByTestId('incident-row-INC-001')).toBeOnTheScreen();
    expect(screen.queryByTestId('incident-row-INC-002')).toBeNull();
  });

  test('keeps expanded note state attached to its incident', async () => {
    await render(<IncidentQueueScreen />);
    await act(async () => { await jest.advanceTimersByTimeAsync(500); });
    await fireEvent.press(screen.getByTestId('expand-button-INC-001'));
    await fireEvent.changeText(screen.getByTestId('note-input-INC-001'), 'Check payment logs');
    await fireEvent.press(screen.getByTestId('expand-button-INC-001'));
    await fireEvent.press(screen.getByTestId('expand-button-INC-002'));
    expect((screen.getByTestId('note-input-INC-002') as any).props.value).toBe('');
    await fireEvent.press(screen.getByTestId('expand-button-INC-002'));
    await fireEvent.press(screen.getByTestId('expand-button-INC-001'));
    expect((screen.getByTestId('note-input-INC-001') as any).props.value).toBe('Check payment logs');
  });

  test('persists rapid bookmarks without losing updates', async () => {
    await render(<IncidentQueueScreen />);
    await act(async () => { await jest.advanceTimersByTimeAsync(500); });
    await fireEvent.press(screen.getByTestId('bookmark-button-INC-001'));
    await fireEvent.press(screen.getByTestId('bookmark-button-INC-002'));
    await fireEvent.press(screen.getByTestId('bookmark-button-INC-003'));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('Saved (3)')).toBeOnTheScreen();
    expect(await AsyncStorage.getItem('incident_queue:bookmarks')).toBe('["INC-001","INC-002","INC-003"]');
  });

  test('acknowledges optimistically and rolls back failed actions with an error', async () => {
    await render(<IncidentQueueScreen />);
    await act(async () => { await jest.advanceTimersByTimeAsync(500); });
    await fireEvent.press(screen.getByTestId('ack-button-INC-001'));
    expect(screen.getByTestId('status-badge-INC-001')).toHaveTextContent('ACK');
    await act(async () => { await jest.advanceTimersByTimeAsync(150); });
    expect(screen.queryByTestId('ack-button-INC-001')).toBeNull();
    incidentApi.failNextAck();
    await fireEvent.press(screen.getByTestId('ack-button-INC-002'));
    expect(screen.getByTestId('status-badge-INC-002')).toHaveTextContent('ACK');
    await act(async () => { await jest.advanceTimersByTimeAsync(150); });
    expect(screen.getByTestId('status-badge-INC-002')).toHaveTextContent('OPEN');
    expect(screen.getByTestId('action-error-banner')).toBeOnTheScreen();
  });
});
