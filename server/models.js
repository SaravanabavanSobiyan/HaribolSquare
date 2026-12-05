const mongoose = require('mongoose');
const { Schema } = mongoose;
const BookingItemSchema = new Schema({
  roomNo: String,
  type: String,
  ac: Boolean,
  price: Number,
}, { _id: false });
const Room = mongoose.models.Room || mongoose.model('Room', new Schema({
  roomNo: { type: String, unique: true },
  bungalow: String,
  beds: String,
  prices: { singleNonAC: Number, familyNonAC: Number, singleAC: Number, familyAC: Number },
  housekeeping: { type: String, enum: ['ready', 'dirty', 'maintenance'], default: 'ready' },
}));
const Booking = mongoose.models.Booking || mongoose.model('Booking', new Schema({
  ref: { type: String, unique: true },
  status: { type: String, default: 'pending', index: true },
  // pending -> payment_submitted -> confirmed -> checked_in -> checked_out (or rejected / cancelled)
  name: String, phone: String, email: String, address: String,
  checkIn: String, checkOut: String, checkInTime: String, checkOutTime: String,
  people: Number, hotWater: Boolean, notes: String,
  advanceRequired: { type: Boolean, default: false },
  roomNos: [String],
  items: [BookingItemSchema],
  bungalow: { code: String, ac: Boolean, price: Number, _id: false },
  nights: Number, total: Number, advance: Number,
  payment: { reference: String, amount: Number, at: Date, _id: false },
  paidAmount: { type: Number, default: 0 },
  staffNote: String,
  checkedInAt: Date, checkedOutAt: Date,
}, { timestamps: true }));
const AdvancePeriod = mongoose.models.AdvancePeriod || mongoose.model('AdvancePeriod', new Schema({
  start: { type: String, required: true },
  end: { type: String, required: true },
}, { timestamps: true }));
const StaffPushSubscription = mongoose.models.StaffPushSubscription || mongoose.model('StaffPushSubscription', new Schema({
  endpoint: { type: String, required: true, unique: true },
  expirationTime: { type: Number, default: null },
  keys: {
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
  },
}, { timestamps: true }));
module.exports = { Room, Booking, AdvancePeriod, StaffPushSubscription };
