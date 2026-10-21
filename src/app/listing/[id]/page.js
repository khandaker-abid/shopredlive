'use client';
import Box from '@mui/material/Box';
import Header from '../../../components/Header';
import ProductDetail from '../../../components/ProductDetail';
import { useParams } from 'next/navigation';

export default function ListingDetailPage() {
  const params = useParams();
  const id = params.id;

  return (
    <Box sx={{ backgroundColor: 'background.default', minHeight: '100vh' }}>
      <Header />
      <Box sx={{ p: { xs: 1, sm: 2 } }}>
        <ProductDetail id={id} />
      </Box>
    </Box>
  );
}


