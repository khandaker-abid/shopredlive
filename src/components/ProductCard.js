import { useState, memo } from 'react';
import Link from 'next/link';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:8000';

function ProductCard({ product }) {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);

  let categoryName = 'General';
  if (product.category) {
    categoryName = typeof product.category === 'object' ? product.category.name : product.category;
  }

  const conditionLabels = {
    'new': 'New',
    'like_new': 'Like New',
    'good': 'Good',
    'fair': 'Fair',
    'poor': 'Poor'
  };
  const conditionLabel = conditionLabels[product.condition] || product.condition || 'Unknown';

  const expiresAt = product.expiresAt ? new Date(product.expiresAt) : null;
  const endsSoon = expiresAt ? (expiresAt.getTime() - Date.now() < 3 * 24 * 60 * 60 * 1000) : false;

  const getImageUrl = (img) => {
    if (!img) return null;
    if (img.startsWith('http')) return img;
    if (img.startsWith('/')) return `${BACKEND_URL}${img}`;
    return img;
  };

  const imageUrl = product.images && product.images.length > 0
    ? getImageUrl(Array.isArray(product.images) ? product.images[0] : product.images)
    : null;

  return (
    <Card sx={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      minHeight: 300,
      borderRadius: 2,
      boxShadow: 'none',
      backgroundColor: 'background.paper',
      transition: 'transform 0.2s, border-color 0.2s, box-shadow 0.2s',
      '&:hover': {
        transform: 'translateY(-4px)',
        borderColor: 'primary.main',
        boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
      }
    }}>
      <CardActionArea LinkComponent={Link} href={`/listing/${product._id || product.id}`}>
        {imageUrl && !imageError ? (
          <Box sx={{ position: 'relative', height: 200 }}>
            {!imageLoaded && (
              <Skeleton
                variant="rectangular"
                height={200}
                animation="wave"
                sx={{ position: 'absolute', top: 0, left: 0, right: 0 }}
              />
            )}
            <img
              src={imageUrl}
              alt={product.name}
              loading="lazy"
              decoding="async"
              onLoad={() => setImageLoaded(true)}
              onError={() => setImageError(true)}
              style={{
                width: '100%',
                height: 200,
                objectFit: 'cover',
                opacity: imageLoaded ? 1 : 0,
                transition: 'opacity 0.3s'
              }}
            />
          </Box>
        ) : (
          <Box data-testid="product-card-placeholder" aria-hidden="true" sx={{
            background: 'linear-gradient(135deg, #6E0E16 0%, #2A2528 100%)',
            height: 200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <Typography component="span" variant="h6" align="center" p={2} sx={{ color: 'text.primary' }}>
              {product.name}
            </Typography>
          </Box>
        )}
        <CardContent sx={{ flexGrow: 1, pt: 1.5 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Chip
              size="small"
              label={categoryName}
              sx={{ height: '20px', fontSize: '0.75rem', mr: 0.5 }}
            />
            <Chip
              size="small"
              label={conditionLabel}
              variant="outlined"
              sx={{ height: '20px', fontSize: '0.75rem', ml: 0.5 }}
            />
          </Box>
          <Typography
            variant="subtitle1"
            noWrap
            fontWeight={600}
            color="text.primary"
            sx={{ mb: 0.5 }}
          >
            {product.name}
          </Typography>
          <Typography
            variant="h6"
            color="primary.light"
            fontWeight={700}
            sx={{ mb: 0.5 }}
          >
            ${product.price}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
            {product.views || 0} views
          </Typography>
          {product.negotiable && (
            <Chip
              label="Negotiable"
              size="small"
              color="primary"
              variant="outlined"
              sx={{ height: '20px', fontSize: '0.7rem' }}
            />
          )}
          {endsSoon && (
            <Chip
              label="Ending soon"
              size="small"
              color="warning"
              variant="outlined"
              sx={{ height: '20px', fontSize: '0.7rem', ml: 0.5 }}
            />
          )}
        </CardContent>
      </CardActionArea>
    </Card>
  );
}

export default memo(ProductCard);


