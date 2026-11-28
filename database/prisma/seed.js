const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const WEEKDAY_HOURS = { open: '09:00', close: '19:00', closed: false };
const LATE_HOURS = { open: '10:00', close: '21:00', closed: false };
const WORKING_HOURS = {
  mon: WEEKDAY_HOURS,
  tue: WEEKDAY_HOURS,
  wed: WEEKDAY_HOURS,
  thu: WEEKDAY_HOURS,
  fri: WEEKDAY_HOURS,
  sat: WEEKDAY_HOURS,
  sun: { ...WEEKDAY_HOURS, closed: true },
};
const LATE_WORKING_HOURS = {
  mon: LATE_HOURS,
  tue: LATE_HOURS,
  wed: LATE_HOURS,
  thu: LATE_HOURS,
  fri: LATE_HOURS,
  sat: LATE_HOURS,
  sun: LATE_HOURS,
};

// Deterministic placeholder photos (picsum.photos' seeded endpoint) — not
// real salon photography, just enough so cards/galleries aren't blank while
// the product is built out before any real salon onboards.
function photo(seed, w = 640, h = 480) {
  return `https://picsum.photos/seed/${seed}/${w}/${h}`;
}

// ---------------------------------------------------------------------------
// Dummy salon catalogue — two city clusters (Mumbai + Bangalore) so search
// returns real results both from the app's Mumbai fallback coordinates and
// from a browser's real geolocation in Bangalore. Every entry here is
// fictional dummy data for local development, not a real business.
// ---------------------------------------------------------------------------
const SALONS = [
  {
    ownerPhone: '+919800000001',
    ownerName: 'Meera Salon Owner',
    name: 'Style Studio Unisex Salon',
    category: 'Unisex',
    description: 'A 3-chair neighbourhood salon offering haircuts, colour, and grooming.',
    city: { name: 'Mumbai', state: 'Maharashtra' },
    lat: 19.076,
    lng: 72.8777,
    hours: WORKING_HOURS,
    badges: ['VERIFIED'],
    media: [photo('style-studio-1'), photo('style-studio-2')],
    services: [
      { name: "Men's Haircut", price: 300, durationMinutes: 30 },
      { name: "Women's Haircut", price: 600, durationMinutes: 45 },
      { name: 'Beard Trim', price: 150, durationMinutes: 15 },
    ],
    staff: [
      { name: 'Ravi Kumar', experienceYears: 8, specializations: ['Fades', 'Beard sculpting'], languages: ['English', 'Hindi'] },
    ],
    reviews: [
      { customerPhone: '+919800000002', customerName: 'Anita Customer', rating: 5, text: 'Great fade, very friendly staff.', serviceIndex: 0, staffIndex: 0 },
      { customerPhone: '+919800003001', customerName: 'Rohan Shah', rating: 4, text: 'Good haircut, slightly long wait.', serviceIndex: 0, staffIndex: 0 },
    ],
  },
  {
    ownerPhone: '+919800001002',
    ownerName: 'Imran Shaikh',
    name: 'The Barber Co. — Bandra',
    category: 'Men',
    description: 'Classic barbershop vibes with hot towel shaves and precision fades.',
    city: { name: 'Mumbai', state: 'Maharashtra' },
    lat: 19.0596,
    lng: 72.8295,
    hours: LATE_WORKING_HOURS,
    badges: ['VERIFIED', 'TOP_RATED'],
    media: [photo('barber-co-1'), photo('barber-co-2'), photo('barber-co-3')],
    services: [
      { name: 'Classic Haircut', price: 350, durationMinutes: 30 },
      { name: 'Hot Towel Shave', price: 250, durationMinutes: 25 },
      { name: 'Haircut + Beard Combo', price: 500, durationMinutes: 45 },
    ],
    staff: [
      { name: 'Salman Qureshi', experienceYears: 12, specializations: ['Classic cuts', 'Hot towel shave'], languages: ['English', 'Hindi', 'Urdu'] },
      { name: 'Akash Yadav', experienceYears: 5, specializations: ['Fades', 'Kids haircut'], languages: ['English', 'Hindi'] },
    ],
    reviews: [
      { customerPhone: '+919800003002', customerName: 'Vikram Rao', rating: 5, text: 'Best shave in Bandra, hands down.', serviceIndex: 1, staffIndex: 0 },
      { customerPhone: '+919800003003', customerName: 'Farhan Ali', rating: 5, text: 'Salman is a legend with the clippers.', serviceIndex: 0, staffIndex: 0 },
      { customerPhone: '+919800003004', customerName: 'Dev Patel', rating: 4, text: 'Solid combo package, will return.', serviceIndex: 2, staffIndex: 1 },
    ],
  },
  {
    ownerPhone: '+919800001003',
    ownerName: 'Pooja Nair',
    name: 'Glow & Glam Beauty Parlour',
    category: 'Women',
    description: 'Bridal makeup, skincare facials and hair spa treatments by certified therapists.',
    city: { name: 'Mumbai', state: 'Maharashtra' },
    lat: 19.0825,
    lng: 72.8811,
    hours: WORKING_HOURS,
    badges: ['VERIFIED', 'FEATURED'],
    media: [photo('glow-glam-1'), photo('glow-glam-2')],
    services: [
      { name: 'Classic Facial', price: 800, durationMinutes: 60 },
      { name: "Women's Haircut & Style", price: 700, durationMinutes: 50 },
      { name: 'Bridal Makeup', price: 6000, durationMinutes: 120 },
    ],
    staff: [
      { name: 'Pooja Nair', experienceYears: 10, specializations: ['Bridal makeup', 'Facials'], languages: ['English', 'Hindi', 'Marathi'] },
    ],
    reviews: [
      { customerPhone: '+919800003005', customerName: 'Shreya Kulkarni', rating: 5, text: 'Pooja did my bridal makeup, absolutely stunning!', serviceIndex: 2, staffIndex: 0 },
      { customerPhone: '+919800003006', customerName: 'Neha Joshi', rating: 5, text: 'Facial left my skin glowing for a week.', serviceIndex: 0, staffIndex: 0 },
    ],
  },
  {
    ownerPhone: '+919800001004',
    ownerName: 'Arjun Mehta',
    name: 'Serenity Spa & Wellness',
    category: 'Spa',
    description: 'Full-body massages, aromatherapy and wellness packages in a calm setting.',
    city: { name: 'Mumbai', state: 'Maharashtra' },
    lat: 19.1136,
    lng: 72.8697,
    hours: LATE_WORKING_HOURS,
    badges: ['VERIFIED', 'PREMIUM_PARTNER'],
    media: [photo('serenity-spa-1'), photo('serenity-spa-2'), photo('serenity-spa-3')],
    services: [
      { name: 'Swedish Massage (60 min)', price: 2000, durationMinutes: 60 },
      { name: 'Aromatherapy Massage (90 min)', price: 2800, durationMinutes: 90 },
      { name: 'Foot Reflexology', price: 900, durationMinutes: 40 },
    ],
    staff: [
      { name: 'Lena Fernandes', experienceYears: 7, specializations: ['Swedish massage', 'Aromatherapy'], languages: ['English', 'Hindi'] },
    ],
    reviews: [
      { customerPhone: '+919800003007', customerName: 'Karan Mehra', rating: 5, text: 'So relaxing, exactly what I needed after a long week.', serviceIndex: 0, staffIndex: 0 },
    ],
  },
  {
    ownerPhone: '+919800001005',
    ownerName: 'Suresh Pillai',
    name: 'Royal Cuts Barbershop',
    category: 'Men',
    description: 'No-frills, fast and sharp haircuts for the working professional.',
    city: { name: 'Mumbai', state: 'Maharashtra' },
    lat: 19.033,
    lng: 72.8697,
    hours: WORKING_HOURS,
    badges: ['VERIFIED'],
    media: [photo('royal-cuts-1')],
    services: [
      { name: "Men's Haircut", price: 200, durationMinutes: 20 },
      { name: 'Beard Trim', price: 100, durationMinutes: 15 },
    ],
    staff: [{ name: 'Suresh Pillai', experienceYears: 15, specializations: ['Quick cuts'], languages: ['English', 'Hindi', 'Malayalam'] }],
    reviews: [
      { customerPhone: '+919800003008', customerName: 'Abhishek Singh', rating: 4, text: 'Quick and clean, great for a weekday trim.', serviceIndex: 0, staffIndex: 0 },
    ],
  },
  {
    ownerPhone: '+919800001006',
    ownerName: 'Zara Khan',
    name: 'Blush Beauty Lounge',
    category: 'Women',
    description: 'Trendy hair colouring, keratin treatments and nail art studio.',
    city: { name: 'Mumbai', state: 'Maharashtra' },
    lat: 19.099,
    lng: 72.8258,
    hours: WORKING_HOURS,
    badges: ['VERIFIED', 'TOP_RATED'],
    media: [photo('blush-lounge-1'), photo('blush-lounge-2')],
    services: [
      { name: 'Global Hair Colour', price: 2500, durationMinutes: 120 },
      { name: 'Keratin Treatment', price: 3500, durationMinutes: 150 },
      { name: 'Manicure + Pedicure', price: 900, durationMinutes: 60 },
    ],
    staff: [{ name: 'Zara Khan', experienceYears: 9, specializations: ['Hair colour', 'Keratin'], languages: ['English', 'Hindi'] }],
    reviews: [
      { customerPhone: '+919800003009', customerName: 'Ishita Verma', rating: 5, text: 'My balayage turned out perfect, highly recommend Zara.', serviceIndex: 0, staffIndex: 0 },
      { customerPhone: '+919800003010', customerName: 'Priya Desai', rating: 4, text: 'Keratin made my hair so much smoother.', serviceIndex: 1, staffIndex: 0 },
    ],
  },
  {
    ownerPhone: '+919800001007',
    ownerName: 'Vikram Gowda',
    name: "UrbanFade Men's Salon",
    category: 'Men',
    description: 'Modern grooming lounge near MG Road specialising in skin fades and styling.',
    city: { name: 'Bangalore', state: 'Karnataka' },
    lat: 12.9716,
    lng: 77.5946,
    hours: LATE_WORKING_HOURS,
    badges: ['VERIFIED', 'TOP_RATED'],
    media: [photo('urbanfade-1'), photo('urbanfade-2')],
    services: [
      { name: 'Skin Fade', price: 400, durationMinutes: 35 },
      { name: "Men's Haircut", price: 300, durationMinutes: 30 },
      { name: 'Beard Styling', price: 200, durationMinutes: 20 },
    ],
    staff: [
      { name: 'Vikram Gowda', experienceYears: 11, specializations: ['Skin fades', 'Beard styling'], languages: ['English', 'Kannada', 'Hindi'] },
      { name: 'Manoj Reddy', experienceYears: 4, specializations: ['Haircuts'], languages: ['English', 'Telugu', 'Kannada'] },
    ],
    reviews: [
      { customerPhone: '+919800004001', customerName: 'Siddharth Rao', rating: 5, text: 'Best skin fade I have gotten in Bangalore.', serviceIndex: 0, staffIndex: 0 },
      { customerPhone: '+919800004002', customerName: 'Naveen Kumar', rating: 5, text: 'Clean lines, great ambience.', serviceIndex: 2, staffIndex: 0 },
    ],
  },
  {
    ownerPhone: '+919800001008',
    ownerName: 'Divya Shetty',
    name: 'Glamour Beauty Studio',
    category: 'Women',
    description: 'Koramangala-based studio for party makeup, facials and hairstyling.',
    city: { name: 'Bangalore', state: 'Karnataka' },
    lat: 12.9352,
    lng: 77.6245,
    hours: WORKING_HOURS,
    badges: ['VERIFIED'],
    media: [photo('glamour-studio-1'), photo('glamour-studio-2')],
    services: [
      { name: 'Party Makeup', price: 1800, durationMinutes: 60 },
      { name: "Women's Haircut", price: 650, durationMinutes: 45 },
      { name: 'Classic Facial', price: 750, durationMinutes: 50 },
    ],
    staff: [{ name: 'Divya Shetty', experienceYears: 8, specializations: ['Makeup', 'Facials'], languages: ['English', 'Kannada', 'Hindi'] }],
    reviews: [
      { customerPhone: '+919800004003', customerName: 'Ramya Iyer', rating: 4, text: 'Lovely makeup for my friend’s wedding.', serviceIndex: 0, staffIndex: 0 },
    ],
  },
  {
    ownerPhone: '+919800001009',
    ownerName: 'Kiran Acharya',
    name: 'Headmasters Unisex Salon',
    category: 'Unisex',
    description: 'HSR Layout family salon — haircuts, colour and grooming for everyone.',
    city: { name: 'Bangalore', state: 'Karnataka' },
    lat: 12.9279,
    lng: 77.6271,
    hours: WORKING_HOURS,
    badges: ['VERIFIED'],
    media: [photo('headmasters-1')],
    services: [
      { name: "Men's Haircut", price: 280, durationMinutes: 30 },
      { name: "Women's Haircut", price: 600, durationMinutes: 45 },
      { name: "Kids' Haircut", price: 200, durationMinutes: 20 },
    ],
    staff: [{ name: 'Kiran Acharya', experienceYears: 6, specializations: ['Family haircuts'], languages: ['English', 'Kannada'] }],
    reviews: [
      { customerPhone: '+919800004004', customerName: 'Sandeep Hegde', rating: 4, text: 'Good for a quick family haircut outing.', serviceIndex: 0, staffIndex: 0 },
    ],
  },
  {
    ownerPhone: '+919800001010',
    ownerName: 'Ananya Bhat',
    name: 'Tranquil Spa Bangalore',
    category: 'Spa',
    description: 'Malleswaram wellness spa offering Ayurvedic and deep-tissue massages.',
    city: { name: 'Bangalore', state: 'Karnataka' },
    lat: 13.0067,
    lng: 77.5667,
    hours: LATE_WORKING_HOURS,
    badges: ['VERIFIED', 'PREMIUM_PARTNER'],
    media: [photo('tranquil-spa-1'), photo('tranquil-spa-2')],
    services: [
      { name: 'Ayurvedic Massage (60 min)', price: 1800, durationMinutes: 60 },
      { name: 'Deep Tissue Massage (90 min)', price: 2600, durationMinutes: 90 },
    ],
    staff: [{ name: 'Ananya Bhat', experienceYears: 9, specializations: ['Ayurvedic massage'], languages: ['English', 'Kannada', 'Hindi'] }],
    reviews: [
      { customerPhone: '+919800004005', customerName: 'Meghana Rao', rating: 5, text: 'Incredibly relaxing, the Ayurvedic massage is a must-try.', serviceIndex: 0, staffIndex: 0 },
    ],
  },
  {
    ownerPhone: '+919800001011',
    ownerName: 'Yusuf Sheikh',
    name: 'Sharp Edge Barbershop',
    category: 'Men',
    description: 'BTM Layout barbershop with a loyal regular crowd and quick turnaround.',
    city: { name: 'Bangalore', state: 'Karnataka' },
    lat: 12.9141,
    lng: 77.6412,
    hours: WORKING_HOURS,
    badges: ['VERIFIED'],
    media: [photo('sharp-edge-1')],
    services: [
      { name: "Men's Haircut", price: 250, durationMinutes: 25 },
      { name: 'Beard Trim', price: 120, durationMinutes: 15 },
    ],
    staff: [{ name: 'Yusuf Sheikh', experienceYears: 10, specializations: ['Fades', 'Beard trims'], languages: ['English', 'Kannada', 'Urdu'] }],
    reviews: [],
  },
  {
    ownerPhone: '+919800001012',
    ownerName: 'Lakshmi Narayan',
    name: 'Radiance Beauty & Bridal',
    category: 'Women',
    description: 'Indiranagar bridal specialists with in-house hairstyling and draping.',
    city: { name: 'Bangalore', state: 'Karnataka' },
    lat: 12.9719,
    lng: 77.6412,
    hours: WORKING_HOURS,
    badges: ['VERIFIED', 'FEATURED'],
    media: [photo('radiance-bridal-1'), photo('radiance-bridal-2')],
    services: [
      { name: 'Bridal Package', price: 8000, durationMinutes: 180 },
      { name: "Women's Haircut & Style", price: 700, durationMinutes: 50 },
      { name: 'Hair Spa', price: 1200, durationMinutes: 60 },
    ],
    staff: [{ name: 'Lakshmi Narayan', experienceYears: 14, specializations: ['Bridal styling', 'Draping'], languages: ['English', 'Kannada', 'Tamil'] }],
    reviews: [
      { customerPhone: '+919800004006', customerName: 'Pavithra Nair', rating: 5, text: 'Made my wedding day so much less stressful. Worth every rupee.', serviceIndex: 0, staffIndex: 0 },
    ],
  },
];


// ---------------------------------------------------------------------------
// Style Finder catalogue. Scores are 0–100 suitability per face shape, based
// on standard face-shape styling guidance (e.g. round faces suit height on
// top + short sides; oblong faces suit width/fringe and avoid extra height).
// Photos are uploaded by an admin from the Admin console (Styles); until then
// the app shows an illustrated placeholder. Upserted by (name, gender) and
// never overwritten, so admin edits survive re-seeding.
// ---------------------------------------------------------------------------
const fit = (oval, round, square, heart, oblong, diamond) => ({ oval, round, square, heart, oblong, diamond });
const STYLES = [
  // Men
  ['MEN', 'Classic Taper', 'Neat, gradually shorter sides with a little length on top. Office-friendly and timeless.', 'Short', 'Low', fit(95, 78, 90, 86, 80, 86)],
  ['MEN', 'Buzz Cut', 'Even, very short all over. Zero styling, sharp and clean.', 'Short', 'Low', fit(90, 55, 95, 62, 58, 80)],
  ['MEN', 'Crew Cut', 'Short sides with slightly longer top you can push forward or up.', 'Short', 'Low', fit(92, 70, 92, 75, 70, 85)],
  ['MEN', 'Side Part', "Gentleman's cut with a clean parting. Smart for weddings and work.", 'Short', 'Medium', fit(95, 82, 92, 88, 85, 86)],
  ['MEN', 'Pompadour', 'Volume swept up and back. Adds height that slims a round face.', 'Medium', 'High', fit(90, 92, 84, 70, 48, 74)],
  ['MEN', 'Quiff', 'Front lifted up and slightly back — modern and versatile.', 'Medium', 'Medium', fit(92, 90, 85, 74, 55, 80)],
  ['MEN', 'Undercut', 'Very short or shaved sides with a longer, contrasting top.', 'Medium', 'Medium', fit(90, 85, 88, 74, 64, 80)],
  ['MEN', 'French Crop', 'Short textured top with a straight fringe. Softens a long forehead.', 'Short', 'Low', fit(90, 70, 88, 86, 90, 90)],
  ['MEN', 'Textured Fringe', 'Messy, piecey fringe brushed forward. Great for a high forehead.', 'Medium', 'Medium', fit(88, 72, 85, 90, 93, 88)],
  ['MEN', 'Faux Hawk', 'Short sides with a raised strip on top — edgy without the full mohawk.', 'Medium', 'Medium', fit(88, 90, 80, 64, 48, 72)],
  ['MEN', 'Slick Back', 'Longer top combed straight back with a glossy finish.', 'Medium', 'High', fit(92, 64, 90, 70, 58, 75)],
  ['MEN', 'Medium Flow', 'Longer, natural-flowing hair around the ears. Relaxed and stylish.', 'Long', 'Medium', fit(90, 62, 85, 86, 88, 86)],
  ['MEN', 'Curly Top Fade', 'Natural curls on top with a faded back and sides.', 'Medium', 'Medium', fit(88, 76, 85, 82, 74, 85)],
  ['MEN', 'Man Bun', 'Long hair tied up neatly at the back or top.', 'Long', 'Medium', fit(86, 60, 86, 74, 68, 80)],
  // Women
  ['WOMEN', 'Long Layers', 'Soft layers through long hair for movement and volume.', 'Long', 'Medium', fit(95, 88, 90, 85, 74, 88)],
  ['WOMEN', 'Bob', 'Chin-length, sleek and classic. Adds width to a long face.', 'Short', 'Medium', fit(92, 62, 70, 88, 90, 84)],
  ['WOMEN', 'Lob (Long Bob)', 'Collarbone-length bob — easy, flattering on most faces.', 'Medium', 'Low', fit(92, 86, 88, 88, 85, 88)],
  ['WOMEN', 'Pixie Cut', 'Short and bold. Shows off cheekbones and eyes.', 'Short', 'Low', fit(90, 55, 64, 92, 58, 86)],
  ['WOMEN', 'Curtain Bangs', 'Face-framing bangs parted in the middle. Shortens a long face.', 'Medium', 'Medium', fit(90, 80, 88, 92, 95, 85)],
  ['WOMEN', 'Butterfly Cut', 'Voluminous layers that look short in front and long at the back.', 'Long', 'Medium', fit(92, 88, 88, 85, 76, 85)],
  ['WOMEN', 'Wolf Cut', 'Shaggy, textured layers with volume on top — trendy and edgy.', 'Medium', 'Medium', fit(88, 74, 82, 85, 86, 82)],
  ['WOMEN', 'Shag Cut', 'Choppy layers and texture throughout for an effortless look.', 'Medium', 'Medium', fit(90, 78, 85, 88, 88, 85)],
  ['WOMEN', 'Blunt Cut', 'One clean line at the ends for thick-looking, sleek hair.', 'Medium', 'Low', fit(92, 60, 64, 82, 86, 80)],
  ['WOMEN', 'Side-Swept Bangs', 'Long fringe swept to one side. Softens angles and slims round faces.', 'Medium', 'Medium', fit(88, 90, 88, 92, 85, 88)],
  ['WOMEN', 'Feather Cut', 'Light, wispy layers that flick outward — a soft classic.', 'Long', 'Medium', fit(90, 85, 88, 85, 80, 85)],
  ['WOMEN', 'U-Cut', 'Layers shaped into a soft U at the back. Easy everyday style.', 'Long', 'Low', fit(90, 82, 85, 85, 74, 85)],
  ['WOMEN', 'Step Cut', 'Distinct stepped layers for volume and bounce.', 'Long', 'Medium', fit(90, 85, 85, 85, 78, 85)],
  ['WOMEN', 'Beach Waves', 'Shoulder-length hair with loose, relaxed waves.', 'Medium', 'High', fit(90, 82, 90, 86, 88, 86)],
];

// Starter photos for the Style Finder: free-to-use images from Unsplash
// (Unsplash License — free for commercial use, no permission needed;
// https://unsplash.com/license). Hotlinked from Unsplash's image CDN as
// Unsplash recommends. Replace any of them from Admin → Style Finder
// catalogue; the seed only fills styles that have no photo yet.
const unsplash = (id) => `https://images.unsplash.com/${id}?w=600&h=750&fit=crop&crop=faces&q=70`;
const STYLE_PHOTOS = {
  'Classic Taper': unsplash('photo-1599011176306-4a96f1516d4d'),
  'Buzz Cut': unsplash('photo-1645857656936-b1bdb9a52059'),
  'Crew Cut': unsplash('photo-1582852629465-2dc90cbcc6d2'),
  'Side Part': unsplash('photo-1627100232173-acf3733f02bc'),
  'Pompadour': unsplash('photo-1562004760-aceed7bb0fe3'),
  'Quiff': unsplash('photo-1594910344569-a542a5f4bdff'),
  'Undercut': unsplash('photo-1568339434343-2a640a1a9946'),
  'French Crop': unsplash('photo-1673118306590-0a82988ba2c3'),
  'Textured Fringe': unsplash('photo-1592061631928-0837e75fab3b'),
  'Faux Hawk': unsplash('photo-1695662917617-a1bfc0e2fbed'),
  'Slick Back': unsplash('photo-1456327102063-fb5054efe647'),
  'Medium Flow': unsplash('photo-1513956589380-bad6acb9b9d4'),
  'Curly Top Fade': unsplash('photo-1644409840040-5130284fe1d6'),
  'Man Bun': unsplash('photo-1551494878-8fcf8715f308'),
  'Long Layers': unsplash('photo-1554519934-e32b1629d9ee'),
  'Bob': unsplash('photo-1658322558683-2524c9b62d04'),
  'Lob (Long Bob)': unsplash('photo-1682450285233-1fb10d4a4616'),
  'Pixie Cut': unsplash('photo-1519362909365-f8591adb630e'),
  'Curtain Bangs': unsplash('photo-1628292180187-3bac5c5b3cb6'),
  'Butterfly Cut': unsplash('photo-1678567535515-e23d231697a1'),
  'Wolf Cut': unsplash('photo-1644976914567-7fce1957e540'),
  'Shag Cut': unsplash('photo-1565090110341-a88f1e62f42b'),
  'Blunt Cut': unsplash('photo-1608877607386-8698047d65a9'),
  'Side-Swept Bangs': unsplash('photo-1778109303711-9bee4d721c7c'),
  'Feather Cut': unsplash('photo-1499557354967-2b2d8910bcca'),
  'U-Cut': unsplash('photo-1766801387034-e0e65f912834'),
  'Step Cut': unsplash('photo-1702910449473-0ed91bb0dd4a'),
  'Beach Waves': unsplash('photo-1658688976101-e19db9ab35d7'),
};

async function main() {
  for (const name of ['Men', 'Women', 'Unisex', 'Spa']) {
    const existing = await prisma.category.findFirst({ where: { name } });
    if (!existing) await prisma.category.create({ data: { name } });
  }

  const cityCache = new Map();
  async function getCity({ name, state }) {
    const key = `${name}|${state}`;
    if (cityCache.has(key)) return cityCache.get(key);
    const city = await prisma.city.upsert({
      where: { name_state: { name, state } },
      update: {},
      create: { name, state, country: 'India' },
    });
    cityCache.set(key, city);
    return city;
  }

  const seeded = [];
  for (const salon of SALONS) {
    const existingBusiness = await prisma.business.findFirst({ where: { name: salon.name } });
    if (existingBusiness) {
      seeded.push(salon.name + ' (already seeded)');
      continue;
    }

    const owner = await prisma.user.upsert({
      where: { phone: salon.ownerPhone },
      update: {},
      create: { name: salon.ownerName, phone: salon.ownerPhone, role: 'OWNER', authProvider: 'PHONE_OTP' },
    });
    const city = await getCity(salon.city);

    const business = await prisma.business.create({
      data: {
        ownerUserId: owner.id,
        name: salon.name,
        category: salon.category,
        description: salon.description,
        verificationStatus: 'VERIFIED',
        lat: salon.lat,
        lng: salon.lng,
        cityId: city.id,
        workingHours: salon.hours,
        trustBadges: { create: salon.badges.map((badgeType) => ({ badgeType, source: 'ADMIN' })) },
        media: { create: salon.media.map((url, order) => ({ url, type: 'IMAGE', order })) },
        services: { create: salon.services },
      },
      include: { services: true },
    });

    const staffRecords = [];
    for (const s of salon.staff) {
      const staff = await prisma.staff.create({
        data: {
          businessId: business.id,
          name: s.name,
          experienceYears: s.experienceYears,
          specializations: s.specializations,
          languages: s.languages,
          // Fictional seed data — pre-verified so demo salons are bookable
          // out of the box, same as their VERIFIED businesses above.
          verified: true,
          verifiedAt: new Date(),
        },
      });
      // No per-stylist shift hours: stylists follow the salon's opening hours
      // (which owners can edit). Seeding fixed 09:00–20:00 shifts here used to
      // cap late-closing salons at 8 PM, with no owner UI to change it.
      staffRecords.push(staff);
    }

    // Reviews require a completed booking to hang off (unique bookingId FK),
    // so each dummy review is backed by a dummy past completed booking.
    let reviewOffsetDays = 3;
    for (const r of salon.reviews) {
      const reviewer = await prisma.user.upsert({
        where: { phone: r.customerPhone },
        update: {},
        create: { name: r.customerName, phone: r.customerPhone, role: 'CUSTOMER', authProvider: 'PHONE_OTP' },
      });
      await prisma.customerProfile.upsert({
        where: { userId: reviewer.id },
        update: {},
        create: { userId: reviewer.id },
      });

      const service = business.services[r.serviceIndex] ?? business.services[0];
      const staff = staffRecords[r.staffIndex] ?? staffRecords[0];
      const slotStart = new Date(Date.now() - reviewOffsetDays * 24 * 60 * 60 * 1000);
      const slotEnd = new Date(slotStart.getTime() + service.durationMinutes * 60 * 1000);
      reviewOffsetDays += 2;

      const booking = await prisma.booking.create({
        data: {
          customerId: reviewer.id,
          businessId: business.id,
          staffId: staff?.id,
          serviceId: service.id,
          slotStart,
          slotEnd,
          status: 'COMPLETED',
        },
      });

      await prisma.review.create({
        data: {
          bookingId: booking.id,
          customerId: reviewer.id,
          businessId: business.id,
          staffId: staff?.id,
          rating: r.rating,
          text: r.text,
        },
      });
    }

    seeded.push(salon.name);
  }

  // Keep the original demo accounts/customer working for manual login testing.
  const customer = await prisma.user.upsert({
    where: { phone: '+919800000002' },
    update: {},
    create: { name: 'Anita Customer', phone: '+919800000002', role: 'CUSTOMER', authProvider: 'PHONE_OTP' },
  });
  await prisma.customerProfile.upsert({
    where: { userId: customer.id },
    update: {},
    create: { userId: customer.id },
  });

  // Admin role can't self-register (FR-1.2) — seed a login-ready account here.
  await prisma.user.upsert({
    where: { phone: '+919800000099' },
    update: {},
    create: { name: 'Trimly Admin', phone: '+919800000099', role: 'ADMIN', authProvider: 'PHONE_OTP' },
  });

  let styleOrder = 0;
  for (const [gender, name, description, length, maintenance, faceShapeFit] of STYLES) {
    await prisma.hairStyle.upsert({
      where: { name_gender: { name, gender } },
      update: {}, // never overwrite admin edits / uploaded photos
      create: { name, gender, description, length, maintenance, faceShapeFit, order: styleOrder, imageUrl: STYLE_PHOTOS[name] ?? null },
    });
    // Fill in a starter photo only where none exists — never replaces an
    // admin-uploaded (or admin-removed-and-replaced) photo.
    if (STYLE_PHOTOS[name]) {
      await prisma.hairStyle.updateMany({ where: { name, gender, imageUrl: null }, data: { imageUrl: STYLE_PHOTOS[name] } });
    }
    styleOrder++;
  }
  console.log(`Style Finder catalogue: ${STYLES.length} styles ensured`);

  console.log('Seeded salons:', seeded);
  console.log('Admin login phone: +919800000099 (use the normal OTP login — devOtp shows in dev)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
