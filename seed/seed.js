'use strict';

// PLACEHOLDER PHOTOS: these are pictures hosted on media.dineazi.com (taken from the Dineazi
// sample site). They are only here so the site looks complete while you wait for CIPASO's
// own photos. Replace them from the admin dashboard (Photos and Menu tabs).
const B = 'https://media.dineazi.com/restaurant-media/';
const GALLERY = [
  B + '118/1769000390819-d0526e7e-6c4e-484f-9cad-77296df4fc37.jpg',
  B + '107/1769000261425-4bd3bc91-ef1b-4ad8-9567-0743dc62de9f.jpg',
  B + '110/1769000300491-0e7b0539-fed7-4b85-b2ff-c6e7c879c87d.jpg',
  B + '126/1769000480563-c1edfbe9-5c61-4e2e-a9d0-908a7abaa843.jpg',
  B + '110/1769000293314-754b619c-273b-48c2-aa3b-94f9692ae841.jpg',
  B + '110/1769000295869-83245acc-689a-4a1c-88b1-1240bfdfe720.jpg',
  B + '126/1769000472112-2f976a79-0578-4843-9bb0-97e68c623a82.jpg',
  B + '107/1769000258943-cc0f2de6-18ff-4c19-8a0d-7485b53d7557.jpg',
  B + '75/1768999418351-d44ccadf-916c-4cbc-aa45-ccc2ea769a8b.jpg',
  B + '144/1769001016982-bb219c07-42c1-406b-a3df-f0d4e3b8cbfb.jpg'
];

let n = 0;
function dish(id, name, description, price, category, extra) {
  const img = GALLERY[n++ % GALLERY.length];
  return Object.assign({
    id: 'm_' + id, name, description, price, category, image: img,
    available: true, featured: false, availableFrom: '', availableTo: ''
  }, extra || {});
}

// SAMPLE MENU AND PRICES (naira). Edit everything from the admin dashboard.
const MENU = [
  dish('akara', 'Akara & Pap', 'Fried bean cakes with smooth pap. A proper morning start.', 1800, 'Breakfast', { availableFrom: '08:00', availableTo: '11:30' }),
  dish('yamegg', 'Yam & Egg Sauce', 'Boiled yam with peppery egg sauce.', 3000, 'Breakfast', { availableFrom: '08:00', availableTo: '11:30' }),
  dish('moimoipap', 'Moi Moi & Custard', 'Steamed bean pudding with warm custard.', 2200, 'Breakfast', { availableFrom: '08:00', availableTo: '11:30' }),

  dish('jollof', 'Jollof Rice & Chicken', 'Party-style smoky jollof with fried chicken and dodo.', 3500, 'Rice & Mains', { featured: true }),
  dish('friedrice', 'Fried Rice & Turkey', 'Vegetable fried rice with grilled turkey.', 4000, 'Rice & Mains'),
  dish('nativejollof', 'Native Jollof (Palm Oil)', 'Firewood-style rice cooked in palm oil with smoked fish.', 3000, 'Rice & Mains'),
  dish('whiterice', 'White Rice & Stew', 'Steamed rice with rich tomato stew and beef.', 2500, 'Rice & Mains'),
  dish('ofada', 'Ofada Rice & Ayamase', 'Local ofada rice with green pepper sauce.', 4500, 'Rice & Mains'),

  dish('egusi', 'Egusi Soup & Pounded Yam', 'Melon seed soup with assorted meat and stockfish.', 4500, 'Soups & Swallows', { featured: true }),
  dish('onugbu', 'Ofe Onugbu & Fufu', 'Bitterleaf soup with assorted meat, served with fufu.', 4500, 'Soups & Swallows'),
  dish('okro', 'Okro Soup & Eba', 'Fresh okro soup with seafood and eba.', 3800, 'Soups & Swallows'),
  dish('ogbono', 'Ogbono Soup & Semo', 'Draw soup with assorted meat and semovita.', 4200, 'Soups & Swallows'),
  dish('efo', 'Efo Riro & Pounded Yam', 'Rich vegetable stew with assorted meat.', 4500, 'Soups & Swallows'),

  dish('ofeakwu', 'Ofe Akwu & Rice', 'Palm fruit stew with fish and country rice.', 4500, 'CIPASO Specials', { featured: true }),
  dish('abacha', 'Abacha (African Salad)', 'Shredded cassava with ugba, palm oil sauce, fish and garden egg leaves.', 3500, 'CIPASO Specials', { featured: true }),
  dish('ukwa', 'Ukwa (Breadfruit)', 'Soft-cooked breadfruit seeds with palm oil sauce.', 3500, 'CIPASO Specials'),
  dish('nkwobi', 'Nkwobi', 'Spiced cow foot in thick palm oil sauce with utazi.', 5500, 'CIPASO Specials', { featured: true }),
  dish('isiewu', 'Isi Ewu', 'Goat head in spicy palm oil sauce.', 6000, 'CIPASO Specials'),

  dish('grillchicken', 'Grilled Chicken', 'Peppered grilled chicken, half portion.', 4500, 'Grills & Small Chops', { featured: true }),
  dish('suya', 'Beef Suya', 'Spiced beef skewers with onions and yaji.', 3000, 'Grills & Small Chops'),
  dish('gizzard', 'Peppered Gizzard', 'Gizzard sautéed in hot pepper sauce.', 2500, 'Grills & Small Chops'),
  dish('moimoi', 'Moi Moi', 'Steamed bean pudding with egg and fish.', 1000, 'Grills & Small Chops'),
  dish('dodo', 'Fried Plantain (Dodo)', 'Ripe plantain, fried golden.', 1000, 'Grills & Small Chops'),
  dish('goatpepper', 'Goat Meat Pepper Soup', 'Hot, aromatic pepper soup with goat meat.', 4500, 'Grills & Small Chops'),
  dish('catfish', 'Catfish Pepper Soup', 'Fresh catfish in spicy broth.', 6000, 'Grills & Small Chops'),

  dish('zobo', 'Zobo', 'Chilled hibiscus drink with ginger and pineapple.', 1000, 'Drinks'),
  dish('chapman', 'Chapman', 'Classic Nigerian cocktail, non-alcoholic.', 2500, 'Drinks'),
  dish('juice', 'Fresh Fruit Juice', 'Blended fruit juice, no added sugar.', 2000, 'Drinks'),
  dish('malt', 'Malt', 'Chilled malt drink.', 800, 'Drinks'),
  dish('soda', 'Soft Drink', 'Coke, Fanta or Sprite, 50cl.', 500, 'Drinks'),
  dish('water', 'Bottled Water', '75cl.', 300, 'Drinks')
];

function defaultData() {
  return {
    settings: {
      name: 'CIPASO',
      tagline: 'Your go-to place for reservation and quick buying of food',
      address: 'Oba-Ile, Akure, Ondo State',
      landmark: 'After Second Gate, opposite the CAC Church in Oke Idalare',
      mapQuery: 'CAC Church, Oke Idalare, Oba-Ile, Akure, Ondo State, Nigeria',
      hours: { open: '08:00', close: '21:00' },
      leadMinutes: 45,
      announcement: [
        'Welcome to CIPASO',
        'Your go-to place for reservation and quick buying of food',
        'Pre-order now and your food is ready when you arrive',
        'Pay by bank transfer and get your confirmation code instantly'
      ],
      // PLACEHOLDER NUMBERS. Replace them in the admin dashboard (Settings tab).
      contacts: [
        { role: 'Manager', name: '', phone: '0800 000 0001' },
        { role: 'Secretary', name: '', phone: '0800 000 0002' },
        { role: 'Orders & Payments Desk', name: '', phone: '0800 000 0003' },
        { role: 'WhatsApp Support', name: '', phone: '0800 000 0004', whatsapp: true }
      ],
      // PLACEHOLDER ACCOUNT. Replace it in the admin dashboard before taking real orders.
      bank: {
        bankName: 'Sample Bank (change this)',
        accountNumber: '0000000000',
        accountName: 'CIPASO'
      }
    },
    categories: ['Breakfast', 'Rice & Mains', 'Soups & Swallows', 'CIPASO Specials', 'Grills & Small Chops', 'Drinks'],
    menu: MENU,
    gallery: GALLERY,
    orders: []
  };
}

module.exports = { defaultData };
