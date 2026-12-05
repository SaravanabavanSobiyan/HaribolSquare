// Single source of truth. Content copied exactly from the Haribol Square rate card.
const P = (sN, fN, sA, fA) => ({ singleNonAC: sN, familyNonAC: fN, singleAC: sA, familyAC: fA });
const ROOMS = [
  { roomNo: '108', bungalow: 'B01', prices: P(3000, 4000, 4500, 5000), beds: 'Double Box Bed & Single Box Bed With Attached Bathroom.' },
  { roomNo: '109', bungalow: 'B01', prices: P(3000, 3500, 4000, 4500), beds: 'Double Box Bed & Single Box Bed With Attached Bathroom' },
  { roomNo: '110', bungalow: 'B01', prices: P(3000, 3500, 4000, 4500), beds: 'Double Box Bed & Single Box Bed With Attached Bathroom.' },
  { roomNo: '111', bungalow: 'B02', prices: P(5000, 7500, 7500, 10000), beds: 'Trible Box Bed & Double Box Bed With Attached Bathroom and TV.' },
  { roomNo: '112', bungalow: 'B02', prices: P(3500, 4000, 4500, 5000), beds: 'Double Box Bed & Single Box Bed With Attached Bathroom.' },
  { roomNo: '113', bungalow: 'B02', prices: P(2500, 3500, null, null), beds: 'Double Box Bed With Attached Bathroom.' },
  { roomNo: '114', bungalow: 'B03', prices: P(3500, 4500, 5000, 5500), beds: "Two Double Box Bed's With Attached Bathroom." },
  { roomNo: '115', bungalow: 'B03', prices: P(3000, 3500, 4000, 5000), beds: 'Double Box Bed & Single Box  Bed With Attached Bathroom.' },
  { roomNo: '117', bungalow: '', prices: P(3500, 4000, null, null), beds: "Two Double Box Bed's With Attached Bathroom." },
  { roomNo: '118', bungalow: '', prices: P(2500, 3500, null, null), beds: "Two Single Box Bed's With Attached Bathroom." },
  { roomNo: '120', bungalow: 'B04', prices: P(2500, 3500, null, null), beds: "Two Double Box Bed's  & Common Washroom." },
  { roomNo: '121', bungalow: 'B04', prices: P(3500, 4000, 4500, 5500), beds: "Two Double Box Bed's With Attached Bathroom." },
  { roomNo: '122', bungalow: 'B04', prices: P(3000, 3500, 4000, 4500), beds: "Tow Single Box Bed's With Attached Bathroom." },
  { roomNo: '123', bungalow: 'B04', prices: P(1500, 2000, null, null), beds: 'Double Box & Common Washroom.' },
  { roomNo: '124', bungalow: 'B04', prices: P(1500, 2000, null, null), beds: 'Double Box & Common Washroom.' },
];
const BUNGALOWS = [
  { code: 'B01', rooms: ['108', '109', '110'], nonAc: 12000, ac: 15000, acNote: '' },
  { code: 'B02', rooms: ['111', '112', '113'], nonAc: 15000, ac: 17500, acNote: "Including Two A/C Room's" },
  { code: 'B03', rooms: ['114', '115'], nonAc: 10000, ac: 12500, acNote: '' },
  { code: 'B04', rooms: ['120', '121', '122', '123', '124'], nonAc: 15000, ac: 17500, acNote: "Including Two A/C Room's" },
];
const NOTES = [
  'Roof Top [3000Rs,5000Rs,10000Rs].',
  'Hot Water Use Additional Charges 500Rs Per Day.',
  "Cooking Area - Under 20 People's 2000Rs Per Day.",
  'Washing Machine 1500Rs Per Day.',
  'Additional Medras - 500Rs.',
  'Hall [Basic 5000Rs to 25000Rs] Additional AC Per Hour 5000Rs.',
  'Check-In Out Time: 22:00 Hours.',
  'Outdoor Programs [Basic 10000Rs to 25000Rs].',
  'Sky lounge Per Head 200Rs.',
  'Travels (Car, Van, Bus - 0772056400)',
  'Valid ID Must Be shown at check-in for all Guests.',
  'Outside Guests Not Allowed in Room Without Registering at Reception.',
  'Any Damage to Will Be Charged to Guest.',
  'Guest Booked a Room and Hall but Did Not Come To Check-in OR Checked-in But Left Without Paying /Returning To The Room and Hall',
].map((text, i) => ({ no: i + 2, text }));
const HOTEL = {
  name: 'Haribol Square',
  address: 'No.342. Sir Pon Ramanathan Road, Maruthanamadam, Jaffna.',
  phones: ['0766667484', '021 3212863', '021 224 3848', '0212243848'],
  whatsapp: '94766667484',
  services: ['ROOMS & BUNGALOWS', 'BANQUET HALL', 'ROOF TOP - RESTAURANT', 'RESTAURANT', 'JAFFNA - SKYLOUNGE', 'OUTDOOR EVENTS', 'TRAVELS & TOURS'],
  bank: { bank: 'BOC', accountNo: '7471119', name: 'S Thavarajah' },
  vision: 'Our vision is to maintain the highest standards of service quality, strengthening our reputation among guests, partners, competitors, and the community. We are dedicated to adopting environmentally friendly technologies and processes that align with both nature and contemporary societal needs. While our success is rooted in tradition, we also embrace modern innovations to enhance our market appeal and engagement with guests and partners.',
  mission: 'The mission of Hotel Haribol is to provide exceptional hospitality services that meet and exceed guest expectations. We strive to make Hotel Haribol a premier venue for business success, memorable meetings, and gala events.',
  tagline: 'Elevating Hospitality to New Heights for Every Guest Experience.',
};
module.exports = { ROOMS, BUNGALOWS, NOTES, HOTEL };
