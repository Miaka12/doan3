const mongoose = require('mongoose');

const adminSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  fullName: { type: String, default: '' },
  email:    { type: String, default: '' },
}, { timestamps: true });

const userSchema = new mongoose.Schema({
  username:  { type: String, required: true, unique: true },
  password:  { type: String, required: true },
  fullName:  { type: String, default: '' },
  studentId: { type: String, default: '', unique: true, sparse: true }, // ← thêm sparse: true
  email:     { type: String, default: '' },
  isActive:  { type: Boolean, default: true },
}, { timestamps: true });

const seatSchema = new mongoose.Schema({
  seatId: { type: String, required: true, unique: true },
  zone:   { type: String, required: true },
  status: { type: String, enum: ['available', 'occupied', 'hogged'], default: 'available' },
  occupant: {
    userId:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    studentId: { type: String, default: null },
    fullName:  { type: String, default: null },
    startTime: { type: Date,   default: null },
  },
}, { timestamps: true });

const seatLogSchema = new mongoose.Schema({
  seatId:    { type: String, required: true },
  action:    { type: String, enum: ['occupied', 'released', 'reported', 'force_released'] },
  userId:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  studentId: { type: String, default: null },
  fullName:  { type: String, default: null },
  duration:  { type: Number, default: 0 },
  weight:    { type: Number, default: null },
  note:      { type: String, default: '' },
}, { timestamps: true });

module.exports = {
  Admin:   mongoose.model('Admin',   adminSchema),
  User:    mongoose.model('User',    userSchema),
  Seat:    mongoose.model('Seat',    seatSchema),
  SeatLog: mongoose.model('SeatLog', seatLogSchema),
};