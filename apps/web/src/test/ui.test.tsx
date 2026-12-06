import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { DataView } from '../ui/DataView';
import { ErrorSummary, TextField } from '../ui/forms';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList } from '../ui/ResponsiveList';
import { matchMedia } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const rows = [{ id: '1', name: 'Alpha', status: 'active' }, { id: '2', name: 'Beta', status: 'draft' }];
const columns = [
  { key: 'name', header: 'Name', primary: true, render: (r: (typeof rows)[number]) => r.name },
  { key: 'status', header: 'Status', render: (r: (typeof rows)[number]) => r.status },
];

describe('ResponsiveList', () => {
  it('renders a table at 768 px and above, with only one view in the DOM', () => {
    matchMedia(true);
    render(<ResponsiveList rows={rows} columns={columns} rowKey={(r) => r.id} caption="Things" />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.queryByRole('list')).toBeNull();
  });
  it('renders cards below 768 px', () => {
    matchMedia(false);
    render(<ResponsiveList rows={rows} columns={columns} rowKey={(r) => r.id} caption="Things" />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('list', { name: 'Things' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Alpha')).toBeInTheDocument();
  });
});

describe('DataView', () => {
  const view = (over: Partial<React.ComponentProps<typeof DataView<string[]>>>) =>
    render(<DataView<string[]> isLoading={false} error={null} data={['a']} isEmpty={(d) => d.length === 0} emptyMessage="Nothing here" {...over}>{(d) => <p>{d.join(',')}</p>}</DataView>);
  it('shows a busy loading state', () => {
    view({ isLoading: true });
    expect(screen.getByText('Loading…')).toHaveAttribute('aria-busy', 'true');
  });
  it('error state shows the server message and a working Retry', async () => {
    const retry = vi.fn();
    view({ error: new ApiError(500, 'INTERNAL_ERROR', 'Server exploded'), onRetry: retry });
    expect(screen.getByRole('alert')).toHaveTextContent('Server exploded');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalled();
  });
  it('empty state and content', () => {
    view({ data: [] });
    expect(screen.getByRole('status')).toHaveTextContent('Nothing here');
  });
  it('content renders when data is present', () => {
    view({});
    expect(screen.getByText('a')).toBeInTheDocument();
  });
});

describe('Pagination', () => {
  it('disables Previous on the first page and Next on the last, and reports pages', async () => {
    const onPage = vi.fn();
    const { rerender } = render(<Pagination page={1} pageSize={20} total={45} onPage={onPage} />);
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPage).toHaveBeenCalledWith(2);
    rerender(<Pagination page={3} pageSize={20} total={45} onPage={onPage} />);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });
  it('a single page shows only the result count', () => {
    render(<Pagination page={1} pageSize={20} total={1} onPage={() => undefined} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('1 result')).toBeInTheDocument();
  });
});

describe('forms', () => {
  it('TextField links the label, the error and aria-invalid', () => {
    render(<TextField id="title" label="Title" error="Required" hint="Short" />);
    const input = screen.getByLabelText('Title');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Required Short');
  });
  it('ErrorSummary is an alert and takes focus', () => {
    render(<ErrorSummary messages={['Title is required']} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveFocus();
    expect(alert).toHaveTextContent('Title is required');
  });
  it('ErrorSummary renders nothing without messages', () => {
    const { container } = render(<ErrorSummary messages={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
