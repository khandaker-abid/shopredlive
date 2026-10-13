'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Box, Card, CardContent, TextField, Button, Typography, Divider,
  FormControl, InputLabel, Select, MenuItem, Chip, CircularProgress,
  IconButton, ImageList, ImageListItem, FormControlLabel, Switch, Collapse
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import DeleteIcon from '@mui/icons-material/Delete';
import { useAuth } from '../context/AuthContext';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:8000';

export default function SellForm() {
  const { user } = useAuth();
  const router = useRouter();
  const fileInputRef = useRef(null);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [images, setImages] = useState([]);
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [form, setForm] = useState({
    name: '',
    price: '',
    description: '',
    category: '',
    condition: 'good',
    negotiable: true,
    allowsMeetup: true,
    allowsShipping: false,
    campus: '',
    area: ''
  });

  useEffect(() => {
    fetchCategories();
  }, []);

  const fetchCategories = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/categories`);
      const data = await res.json();
      setCategories(data);
    } catch (error) {
      console.error('Error fetching categories:', error);
    }
  };

  function onChange(e) {
    const { name, value, type, checked } = e.target;
    setForm({
      ...form,
      [name]: type === 'checkbox' || type === 'switch' ? checked : value
    });
  }

  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    setUploading(true);
    const formData = new FormData();
    files.forEach(file => formData.append('images', file));

    try {
      const res = await fetch(`${BACKEND_URL}/upload`, {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      setImages(prev => [...prev, ...data.urls]);
    } catch (error) {
      console.error('Error uploading images:', error);
      alert('Error uploading images');
    } finally {
      setUploading(false);
    }
  };

  const removeImage = (index) => {
    setImages(prev => prev.filter((_, i) => i !== index));
  };

  async function onSubmit(e) {
    e.preventDefault();

    if (!user) {
      router.push('/login');
      return;
    }

    setLoading(true);
    try {
      const productData = {
        product: {
          name: form.name,
          description: form.description,
          price: parseFloat(form.price),
          category: form.category || null,
          condition: form.condition,
          negotiable: form.negotiable,
          allowsMeetup: form.allowsMeetup,
          allowsShipping: form.allowsShipping,
          images: images,
          seller: user._id,
          status: saveAsDraft ? 'draft' : 'active',
          location: {
            campus: form.campus,
            area: form.area
          }
        }
      };

      const response = await fetch(`${BACKEND_URL}/newProduct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productData)
      });

      if (response.ok) {
        const newProduct = await response.json();
        router.push(`/listing/${newProduct._id}`);
      } else {
        alert('Error listing item. Please try again.');
      }
    } catch (error) {
      console.error('Error:', error);
      alert('Error listing item. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  if (!user) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh' }}>
        <Typography>Please log in to list items.</Typography>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'flex-start',
        padding: { xs: 0, sm: 3 },
        backgroundColor: 'background.default'
      }}
    >
      <Card
        sx={{
          maxWidth: 600,
          width: '100%',
          backgroundColor: 'background.paper',
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 3,
          boxShadow: 4,
          overflow: 'visible'
        }}
      >
        <CardContent sx={{ padding: { xs: 2.5, sm: 4 } }}>
          <Typography
            variant="h4"
            sx={{ fontWeight: 800, color: 'text.primary', marginBottom: 3, textAlign: 'center', fontSize: { xs: '1.75rem', sm: '2.125rem' } }}
          >
            List New Item
          </Typography>

          <Divider sx={{ marginBottom: 3 }} />

          <form onSubmit={onSubmit}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
              <Box
                sx={{
                  border: '2px dashed',
                  borderColor: 'divider',
                  borderRadius: 2,
                  p: 2,
                  textAlign: 'center',
                  cursor: 'pointer',
                  '&:hover': { borderColor: 'primary.main' }
                }}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleImageUpload}
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                />
                {uploading ? (
                  <CircularProgress size={24} />
                ) : (
                  <>
                    <CloudUploadIcon sx={{ fontSize: 36, color: 'text.secondary', mb: 0.5 }} />
                    <Typography color="text.secondary">
                      Add photos (optional, up to 10)
                    </Typography>
                  </>
                )}
              </Box>

              {images.length > 0 && (
                <ImageList cols={4} rowHeight={90} gap={8} sx={{ m: 0 }}>
                  {images.map((img, index) => (
                    <ImageListItem key={index} sx={{ position: 'relative' }}>
                      <img
                        src={img.startsWith('/') ? `${BACKEND_URL}${img}` : img}
                        alt={`Upload ${index + 1}`}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 4 }}
                      />
                      <IconButton
                        size="small"
                        onClick={() => removeImage(index)}
                        sx={{
                          position: 'absolute',
                          top: 2,
                          right: 2,
                          bgcolor: 'background.paper',
                          '&:hover': { bgcolor: 'error.main', color: 'white' }
                        }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </ImageListItem>
                  ))}
                </ImageList>
              )}

              <TextField
                name="name"
                label="What are you selling?"
                value={form.name}
                onChange={onChange}
                variant="outlined"
                fullWidth
                required
                placeholder="e.g., Calculus textbook, 8th edition"
              />

              <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
                <TextField
                  name="price"
                  label="Price ($)"
                  value={form.price}
                  onChange={onChange}
                  variant="outlined"
                  type="number"
                  fullWidth
                  required
                  placeholder="0.00"
                  inputProps={{ min: 0, step: 0.01, inputMode: 'decimal' }}
                />

                <FormControl fullWidth variant="outlined" required>
                  <InputLabel id="condition-label">Condition</InputLabel>
                  <Select
                    labelId="condition-label"
                    name="condition"
                    value={form.condition}
                    onChange={onChange}
                    label="Condition"
                  >
                    <MenuItem value="new">New</MenuItem>
                    <MenuItem value="like_new">Like New</MenuItem>
                    <MenuItem value="good">Good</MenuItem>
                    <MenuItem value="fair">Fair</MenuItem>
                    <MenuItem value="poor">Poor</MenuItem>
                  </Select>
                </FormControl>
              </Box>

              <FormControl fullWidth variant="outlined">
                <InputLabel id="category-label">Category</InputLabel>
                <Select
                  labelId="category-label"
                  name="category"
                  value={form.category}
                  onChange={onChange}
                  label="Category"
                >
                  <MenuItem value="">Select category</MenuItem>
                  {categories.map((cat) => (
                    <MenuItem key={cat._id} value={cat._id}>
                      {cat.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <TextField
                name="description"
                label="Description"
                value={form.description}
                onChange={onChange}
                variant="outlined"
                multiline
                minRows={3}
                fullWidth
                required
                placeholder="Condition details, flaws, pickup notes..."
              />

              <Box>
                <Button
                  variant="text"
                  size="small"
                  onClick={() => setShowMore((v) => !v)}
                  aria-expanded={showMore}
                  endIcon={
                    <ExpandMoreIcon
                      sx={{ transform: showMore ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
                    />
                  }
                  sx={{ color: 'text.secondary', px: 0 }}
                >
                  {showMore ? 'Hide extra options' : 'More options (location, delivery, draft)'}
                </Button>
                <Collapse in={showMore} unmountOnExit>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 2 }}>
                    <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
                      <TextField
                        name="campus"
                        label="Campus"
                        value={form.campus}
                        onChange={onChange}
                        variant="outlined"
                        fullWidth
                        placeholder="e.g., Main Campus"
                      />
                      <TextField
                        name="area"
                        label="Area/Building"
                        value={form.area}
                        onChange={onChange}
                        variant="outlined"
                        fullWidth
                        placeholder="e.g., Student Union"
                      />
                    </Box>

                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                      <Chip
                        label="Price Negotiable"
                        color={form.negotiable ? "primary" : "default"}
                        variant={form.negotiable ? "filled" : "outlined"}
                        onClick={() => setForm({...form, negotiable: !form.negotiable})}
                        clickable
                      />
                      <Chip
                        label="Meetup Available"
                        color={form.allowsMeetup ? "primary" : "default"}
                        variant={form.allowsMeetup ? "filled" : "outlined"}
                        onClick={() => setForm({...form, allowsMeetup: !form.allowsMeetup})}
                        clickable
                      />
                      <Chip
                        label="Shipping Available"
                        color={form.allowsShipping ? "primary" : "default"}
                        variant={form.allowsShipping ? "filled" : "outlined"}
                        onClick={() => setForm({...form, allowsShipping: !form.allowsShipping})}
                        clickable
                      />
                    </Box>

                    <FormControlLabel
                      control={
                        <Switch
                          checked={saveAsDraft}
                          onChange={(e) => setSaveAsDraft(e.target.checked)}
                        />
                      }
                      label="Save as draft (not visible in search)"
                    />
                  </Box>
                </Collapse>
              </Box>

              <Typography variant="caption" color="text.secondary">
                Listings expire after 30 days. You can renew or bump them later.
              </Typography>

              <Button
                type="submit"
                variant="contained"
                disabled={loading}
                sx={{
                  marginTop: 1,
                  fontSize: '1.1rem',
                  padding: 1.5,
                  borderRadius: 2,
                }}
              >
                {loading ? <CircularProgress size={24} color="inherit" /> : (saveAsDraft ? 'Save Draft' : 'Post Listing')}
              </Button>
            </Box>
          </form>
        </CardContent>
      </Card>
    </Box>
  );
}
