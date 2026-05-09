require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');
const { Admin, User, Seat, SeatLog } = require('./models');

async function seed() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('✅  Connected to MongoDB');

  // Xoá sạch dữ liệu cũ
  await Promise.all([Admin.deleteMany(), User.deleteMany(), Seat.deleteMany(), SeatLog.deleteMany()]);
  console.log('🗑   Cleared old data');

  const hash = p => bcrypt.hashSync(p, 10);
  const ago  = m => new Date(Date.now() - m * 60000);

  // ── Admins — collection riêng ────────────────────────────
  await Admin.insertMany([
    { username: 'admin',  password: hash('admin123'), fullName: 'Quản trị viên chính', email: 'admin@library.vn' },
    { username: 'admin2', password: hash('admin123'), fullName: 'Quản trị viên 2',     email: 'admin2@library.vn' },
  ]);
  console.log('🔑  Created 2 admins  (collection: admins)');

  // ── Users — sinh viên ────────────────────────────────────
  const users = await User.insertMany([
    { username: 'SV12345', password: hash('123456'), fullName: 'Nguyễn Văn A', studentId: 'SV12345', email: 'sva@sv.vn' },
    { username: 'SV98761', password: hash('123456'), fullName: 'Trần Thị B',   studentId: 'SV98761', email: 'svb@sv.vn' },
    { username: 'SV55500', password: hash('123456'), fullName: 'Lê Văn C',     studentId: 'SV55500', email: 'svc@sv.vn' },
  ]);
  console.log(`👤  Created ${users.length} users  (collection: users)`);

  const svA = users.find(u => u.username === 'SV12345');
  const svB = users.find(u => u.username === 'SV98761');

  // ── Seats ────────────────────────────────────────────────
  await Seat.insertMany([
    { seatId:'A1', zone:'A', status:'available' },
    { seatId:'A2', zone:'A', status:'occupied',  occupant:{ userId:svA._id, studentId:'SV12345', fullName:'Nguyễn Văn A', startTime:ago(135) } },
    { seatId:'A3', zone:'A', status:'available' },
    { seatId:'A4', zone:'A', status:'hogged',    occupant:{ userId:null, studentId:null, fullName:null, startTime:ago(45) } },
    { seatId:'B1', zone:'B', status:'available' },
    { seatId:'B2', zone:'B', status:'available' },
    { seatId:'B3', zone:'B', status:'occupied',  occupant:{ userId:svB._id, studentId:'SV98761', fullName:'Trần Thị B', startTime:ago(35) } },
    { seatId:'B4', zone:'B', status:'hogged',    occupant:{ userId:null, studentId:null, fullName:null, startTime:ago(125) } },
    { seatId:'C1', zone:'C', status:'available' },
    { seatId:'C2', zone:'C', status:'available' },
    { seatId:'C3', zone:'C', status:'available' },
    { seatId:'C4', zone:'C', status:'available' },
  ]);
  console.log('🪑  Created 12 seats');

  // ── Sample logs ──────────────────────────────────────────
  await SeatLog.insertMany([
    { seatId:'A2', action:'occupied',  userId:svA._id, studentId:'SV12345', fullName:'Nguyễn Văn A', createdAt:ago(135) },
    { seatId:'B3', action:'occupied',  userId:svB._id, studentId:'SV98761', fullName:'Trần Thị B',   createdAt:ago(35)  },
    { seatId:'A1', action:'released',  userId:svA._id, studentId:'SV12345', fullName:'Nguyễn Văn A', duration:60, createdAt:ago(200) },
    { seatId:'C1', action:'reported',  note:'Có balo không có người', createdAt:ago(20) },
  ]);
  console.log('📋  Created sample logs');

  console.log('\n🎉  Seed hoàn tất!');
  console.log('');
  console.log('  MongoDB Compass sẽ thấy 2 collection tách biệt:');
  console.log('  smart_library > admins  →  admin / admin123');
  console.log('  smart_library > admins  →  admin2 / admin123');
  console.log('  smart_library > users   →  SV12345 / 123456');
  console.log('  smart_library > users   →  SV98761 / 123456');

  mongoose.disconnect();
}

seed().catch(err => { console.error(err); process.exit(1); });