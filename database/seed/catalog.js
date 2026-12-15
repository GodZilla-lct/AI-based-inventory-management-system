'use strict';
/** Synthetic clothing catalogue for a Pakistani brand. Prices in PKR (converted to paisa by the seed). */

const COLORS = {
  Indigo: '#3F4C8C', Maroon: '#7A1F2B', Ivory: '#F4EFE1', Black: '#1A1A1A', White: '#FAFAFA', Olive: '#6B6B3A',
  Navy: '#1F2A44', Grey: '#8A8A8A', Mustard: '#D4A017', Teal: '#2A7F7F', Pink: '#E8A0B4', Beige: '#D8C3A5',
  'Sky blue': '#87CEEB', Rust: '#B7410E', Charcoal: '#36454F', Mint: '#A8D5BA',
};
const ADULT = ['S', 'M', 'L', 'XL'];
const ADULT6 = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const KIDS = ['2-3Y', '4-5Y', '6-7Y', '8-9Y', '10-11Y'];

// [styleCode, name, category, gender, season, price, fabric, fit, sizes, colors, launchedDaysAgo]
const PRODUCTS = [
  ['LK-PR', 'Lawn Kurta, Printed', 'kurta', 'women', 'summer', 3490, 'Lawn cotton', 'Regular', ADULT, ['Indigo', 'Maroon', 'Ivory'], 250],
  ['LK-EM', 'Lawn Kurta, Embroidered', 'kurta', 'women', 'summer', 5490, 'Lawn cotton', 'Regular', ADULT, ['Ivory', 'Pink', 'Mint', 'Teal'], 240],
  ['KK-ST', 'Khaddar Kurta, Straight', 'kurta', 'women', 'winter', 4290, 'Khaddar', 'Straight', ADULT, ['Rust', 'Mustard', 'Olive', 'Black'], 70],
  ['LS-3P', 'Linen 3-Piece Suit', 'suit', 'women', 'winter', 8990, 'Linen', 'Regular', ADULT, ['Maroon', 'Navy', 'Beige'], 60],
  ['LW-2P', 'Lawn 2-Piece Suit', 'suit', 'women', 'summer', 6490, 'Lawn cotton', 'Regular', ADULT, ['Sky blue', 'Pink', 'White', 'Mint'], 230],
  ['CT-TR', 'Cambric Trousers', 'trousers', 'women', 'all_season', 1990, 'Cambric', 'Straight', ADULT, ['White', 'Black', 'Beige'], 300],
  ['WS-SH', 'Wool Shawl', 'shawl', 'women', 'winter', 5990, 'Wool blend', 'Free', ['FREE'], ['Maroon', 'Charcoal', 'Beige', 'Navy'], 55],
  ['DP-CH', 'Chiffon Dupatta', 'dupatta', 'women', 'all_season', 2490, 'Chiffon', 'Free', ['FREE'], ['Ivory', 'Pink', 'Teal', 'Mustard', 'Black'], 200],
  ['WC-CD', 'Women Knit Cardigan', 'sweater', 'women', 'winter', 4990, 'Acrylic knit', 'Regular', ADULT, ['Beige', 'Grey', 'Maroon'], 50],
  ['WJ-PF', 'Women Puffer Jacket', 'jacket', 'women', 'winter', 9490, 'Nylon, poly fill', 'Regular', ADULT, ['Black', 'Olive', 'Pink'], 45],
  ['KS-CL', 'Kameez Shalwar, Classic', 'shalwar-kameez', 'men', 'all_season', 4790, 'Wash & wear', 'Regular', ADULT6, ['White', 'Black', 'Grey', 'Navy', 'Beige'], 280],
  ['KS-KH', 'Kameez Shalwar, Khaddar', 'shalwar-kameez', 'men', 'winter', 5990, 'Khaddar', 'Regular', ADULT6, ['Charcoal', 'Olive', 'Navy', 'Rust'], 65],
  ['MK-LN', 'Men Linen Kurta', 'kurta', 'men', 'summer', 3990, 'Linen', 'Slim', ADULT6, ['White', 'Sky blue', 'Beige', 'Mint'], 220],
  ['CP-PK', 'Cotton Polo', 'polo', 'men', 'all_season', 2490, 'Pique cotton', 'Regular', ADULT6, ['White', 'Navy', 'Black', 'Grey', 'Olive'], 310],
  ['GT-BS', 'Graphic Tee', 'tshirt', 'men', 'summer', 1490, 'Jersey cotton', 'Regular', ADULT, ['White', 'Black', 'Grey', 'Mustard'], 190],
  ['OX-SH', 'Oxford Shirt', 'shirt', 'men', 'all_season', 3290, 'Oxford cotton', 'Slim', ADULT6, ['White', 'Sky blue', 'Pink'], 260],
  ['CT-SL', 'Chino Trousers', 'trousers', 'men', 'all_season', 3990, 'Cotton twill', 'Slim', ['S', 'M', 'L', 'XL', 'XXL'], ['Beige', 'Navy', 'Olive', 'Black'], 290],
  ['DN-SL', 'Slim Jeans', 'jeans', 'men', 'all_season', 4490, 'Denim', 'Slim', ['S', 'M', 'L', 'XL', 'XXL'], ['Indigo', 'Black', 'Grey'], 270],
  ['DJ-CL', 'Denim Jacket', 'jacket', 'men', 'winter', 7990, 'Denim', 'Regular', ADULT, ['Indigo', 'Black'], 80],
  ['FH-BS', 'Fleece Hoodie', 'hoodie', 'men', 'winter', 4990, 'Fleece', 'Regular', ADULT6, ['Black', 'Grey', 'Olive', 'Navy', 'Maroon'], 75],
  ['PJ-MN', 'Men Puffer Jacket', 'jacket', 'men', 'winter', 10990, 'Nylon, poly fill', 'Regular', ADULT, ['Black', 'Navy', 'Olive'], 40],
  ['SW-CR', 'Crew Neck Sweater', 'sweater', 'men', 'winter', 4490, 'Acrylic knit', 'Regular', ADULT6, ['Charcoal', 'Navy', 'Maroon', 'Beige'], 60],
  ['WC-VS', 'Waistcoat', 'waistcoat', 'men', 'winter', 6990, 'Wool blend', 'Slim', ADULT, ['Black', 'Charcoal', 'Beige'], 90],
  ['TS-TR', 'Track Suit', 'activewear', 'men', 'winter', 5490, 'Polyester fleece', 'Regular', ADULT, ['Black', 'Navy', 'Grey'], 85],
  ['SH-BR', 'Bermuda Shorts', 'shorts', 'men', 'summer', 1990, 'Cotton twill', 'Regular', ADULT, ['Beige', 'Navy', 'Olive'], 210],
  ['KT-PR', 'Kids Printed Tee', 'tshirt', 'kids', 'summer', 1290, 'Jersey cotton', 'Regular', KIDS, ['White', 'Sky blue', 'Mustard', 'Pink'], 180],
  ['KK-KS', 'Kids Kameez Shalwar', 'shalwar-kameez', 'kids', 'all_season', 2490, 'Cotton', 'Regular', KIDS, ['White', 'Sky blue', 'Beige'], 250],
  ['KH-FL', 'Kids Fleece Hoodie', 'hoodie', 'kids', 'winter', 2990, 'Fleece', 'Regular', KIDS, ['Navy', 'Pink', 'Grey', 'Teal'], 70],
  ['KJ-PF', 'Kids Puffer Jacket', 'jacket', 'kids', 'winter', 5490, 'Nylon, poly fill', 'Regular', KIDS, ['Navy', 'Pink', 'Black'], 50],
  ['KF-FR', 'Girls Frock', 'frock', 'kids', 'summer', 2790, 'Lawn cotton', 'Regular', KIDS, ['Pink', 'Mint', 'Ivory', 'Sky blue'], 200],
  ['KJ-JN', 'Kids Jeans', 'jeans', 'kids', 'all_season', 2290, 'Denim', 'Regular', KIDS, ['Indigo', 'Black'], 240],
  ['KS-SW', 'Kids Sweater', 'sweater', 'kids', 'winter', 2490, 'Acrylic knit', 'Regular', KIDS, ['Maroon', 'Navy', 'Mustard'], 58],
  ['WT-PL', 'Women Palazzo', 'trousers', 'women', 'summer', 2290, 'Viscose', 'Wide', ADULT, ['Black', 'Ivory', 'Teal'], 205],
  ['WK-KH', 'Women Khaddar 3-Piece', 'suit', 'women', 'winter', 7490, 'Khaddar', 'Regular', ADULT, ['Mustard', 'Rust', 'Navy', 'Olive'], 35],
  ['NP-NW', 'Women Night Suit', 'sleepwear', 'women', 'all_season', 2990, 'Cotton', 'Relaxed', ADULT, ['Pink', 'Mint', 'Sky blue'], 150],
  ['WS-KS', 'Embroidered Wedding Kurta', 'kurta', 'women', 'winter', 12990, 'Raw silk', 'Regular', ADULT, ['Maroon', 'Ivory', 'Teal'], 20],
];

const CATEGORIES = [
  ['kurta', 'Kurta'], ['suit', 'Unstitched and stitched suits'], ['trousers', 'Trousers'], ['shawl', 'Shawls'], ['dupatta', 'Dupattas'],
  ['sweater', 'Sweaters and cardigans'], ['jacket', 'Jackets'], ['shalwar-kameez', 'Shalwar kameez'], ['polo', 'Polos'],
  ['tshirt', 'T-shirts'], ['shirt', 'Shirts'], ['jeans', 'Jeans'], ['hoodie', 'Hoodies'], ['waistcoat', 'Waistcoats'],
  ['activewear', 'Activewear'], ['shorts', 'Shorts'], ['frock', 'Frocks'], ['sleepwear', 'Sleepwear'],
];

const RETAILERS = [
  ['Al-Noor Garments', 'Sialkot', 'Bilal Noor'], ['Style Hub Traders', 'Lahore', 'Hamza Iqbal'], ['Rang Collection', 'Gujrat', 'Nadia Rana'],
  ['Zeenat Fabrics', 'Multan', 'Zeenat Bibi'], ['Karachi Kapra House', 'Karachi', 'Faisal Memon'], ['Faisal Fashion Point', 'Faisalabad', 'Asad Ali'],
  ['Pindi Cloth Mart', 'Rawalpindi', 'Kamran Shah'], ['Peshawar Libas', 'Peshawar', 'Gul Khan'], ['Gujranwala Garments', 'Gujranwala', 'Usama Butt'],
  ['Mirpur Style Corner', 'Mirpur', 'Saima Akhtar'], ['Sargodha Fashion', 'Sargodha', 'Imran Cheema'], ['Bahawalpur Bazaar', 'Bahawalpur', 'Ali Raza'],
  ['Quetta Kids Wear', 'Quetta', 'Noor Ahmed'], ['Hyderabad Hues', 'Hyderabad', 'Rafiq Soomro'], ['Islamabad Ensemble', 'Islamabad', 'Mehwish Khan'],
];

const COLOR_CODES = Object.fromEntries(Object.keys(COLORS).map((c) => [c, c.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()]));
COLOR_CODES['Sky blue'] = 'SKY'; COLOR_CODES.Charcoal = 'CHR'; COLOR_CODES.Mint = 'MNT'; COLOR_CODES.Mustard = 'MUS';

module.exports = { COLORS, COLOR_CODES, PRODUCTS, CATEGORIES, RETAILERS };
