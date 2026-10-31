import { render, screen, fireEvent } from '@testing-library/react';
import ProductCard from '@/components/ProductCard';

const baseProduct = {
  _id: 'abc123',
  name: 'Calculus Textbook',
  price: 45,
  condition: 'good',
  category: { name: 'Books' },
  images: [],
  views: 12,
  negotiable: false,
};

describe('ProductCard', () => {
  it('renders product name as the card heading and the price', () => {
    render(<ProductCard product={baseProduct} />);
    expect(screen.getByRole('heading', { name: 'Calculus Textbook' })).toBeInTheDocument();
    expect(screen.getByText('$45')).toBeInTheDocument();
  });

  it('shows category and condition chips', () => {
    render(<ProductCard product={baseProduct} />);
    expect(screen.getByText('Books')).toBeInTheDocument();
    expect(screen.getByText('Good')).toBeInTheDocument();
  });

  it('accepts a plain string category and falls back for unknown conditions', () => {
    render(<ProductCard product={{ ...baseProduct, category: 'Electronics', condition: undefined }} />);
    expect(screen.getByText('Electronics')).toBeInTheDocument();
    expect(screen.getByText('Unknown')).toBeInTheDocument();
  });

  it('shows the view count', () => {
    render(<ProductCard product={baseProduct} />);
    expect(screen.getByText('12 views')).toBeInTheDocument();
  });

  it('shows Negotiable chip when negotiable is true', () => {
    render(<ProductCard product={{ ...baseProduct, negotiable: true }} />);
    expect(screen.getByText('Negotiable')).toBeInTheDocument();
  });

  it('hides Negotiable chip when negotiable is false', () => {
    render(<ProductCard product={baseProduct} />);
    expect(screen.queryByText('Negotiable')).not.toBeInTheDocument();
  });

  it('shows "Ending soon" when expiry is within 3 days', () => {
    const soon = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    render(<ProductCard product={{ ...baseProduct, expiresAt: soon }} />);
    expect(screen.getByText('Ending soon')).toBeInTheDocument();
  });

  it('does not show "Ending soon" when expiry is far away', () => {
    const far = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    render(<ProductCard product={{ ...baseProduct, expiresAt: far }} />);
    expect(screen.queryByText('Ending soon')).not.toBeInTheDocument();
  });

  it('renders a decorative placeholder when no image is provided', () => {
    render(<ProductCard product={{ ...baseProduct, images: [] }} />);
    const placeholder = screen.getByTestId('product-card-placeholder');
    expect(placeholder).toHaveAttribute('aria-hidden', 'true');
    expect(placeholder).toHaveTextContent('Calculus Textbook');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('renders the first image with the product name as alt text', () => {
    render(<ProductCard product={{ ...baseProduct, images: ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg'] }} />);
    const img = screen.getByRole('img', { name: 'Calculus Textbook' });
    expect(img).toHaveAttribute('src', 'https://cdn.example.com/a.jpg');
    expect(screen.queryByTestId('product-card-placeholder')).not.toBeInTheDocument();
  });

  it('prefixes relative image paths with the backend URL', () => {
    render(<ProductCard product={{ ...baseProduct, images: ['/uploads/a.jpg'] }} />);
    expect(screen.getByRole('img')).toHaveAttribute('src', 'http://localhost:8000/uploads/a.jpg');
  });

  it('falls back to the placeholder if the image fails to load', () => {
    render(<ProductCard product={{ ...baseProduct, images: ['https://cdn.example.com/broken.jpg'] }} />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByTestId('product-card-placeholder')).toBeInTheDocument();
  });

  it('links to the correct listing page', () => {
    render(<ProductCard product={baseProduct} />);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/listing/abc123');
  });
});
