import { render, screen, fireEvent } from '@testing-library/react';
import WishlistButton from '@/components/WishlistButton';

let mockUser = { _id: 'user1' };
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser }),
}));

const STORAGE_KEY = 'wishlist_user1';

beforeEach(() => {
  mockUser = { _id: 'user1' };
  localStorage.clear();
});

describe('WishlistButton', () => {
  it('renders unsaved state by default', () => {
    render(<WishlistButton productId="prod1" />);
    expect(screen.getByRole('button', { name: /save to wishlist/i })).toBeInTheDocument();
  });

  it('renders saved state when product is already in localStorage', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(['prod1']));
    render(<WishlistButton productId="prod1" />);
    expect(screen.getByRole('button', { name: /remove from wishlist/i })).toBeInTheDocument();
  });

  it('toggles to saved on click and updates its label', () => {
    render(<WishlistButton productId="prod2" />);
    fireEvent.click(screen.getByRole('button', { name: /save to wishlist/i }));
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    expect(stored).toContain('prod2');
    expect(screen.getByRole('button', { name: /remove from wishlist/i })).toBeInTheDocument();
  });

  it('removes from wishlist on second click', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(['prod3']));
    render(<WishlistButton productId="prod3" />);
    fireEvent.click(screen.getByRole('button'));
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    expect(stored).not.toContain('prod3');
    expect(screen.getByRole('button', { name: /save to wishlist/i })).toBeInTheDocument();
  });

  it('keeps other saved items when toggling one product', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(['keep-me']));
    render(<WishlistButton productId="prod4" />);
    fireEvent.click(screen.getByRole('button'));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY))).toEqual(['keep-me', 'prod4']);
  });

  it('does not trigger the parent card link when clicked', () => {
    const onParentClick = jest.fn();
    render(
      <div onClick={onParentClick}>
        <WishlistButton productId="prod5" />
      </div>
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it('recovers from a corrupted wishlist entry', () => {
    localStorage.setItem(STORAGE_KEY, 'not-json');
    render(<WishlistButton productId="prod6" />);
    expect(screen.getByRole('button', { name: /save to wishlist/i })).toBeInTheDocument();
  });

  it('renders nothing when logged out', () => {
    mockUser = null;
    const { container } = render(<WishlistButton productId="prod1" />);
    expect(container).toBeEmptyDOMElement();
  });
});
