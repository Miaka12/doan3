require('dotenv').config();

const express    = require('express');
const http       = require('http');
const { Server } = require('socket.io');
const mongoose   = require('mongoose');
const cors       = require('cors');
const bcrypt     = require('bcryptjs');
const jwt        = require('jsonwebtoken');
const path       = require('path');

const { Admin, User, Seat, SeatLog }   = require('./models');
const { auth, adminOnly, verifyToken } = require('./middleware');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST', 'PATCH', 'DELETE'] },
});

const PORT = process.env.PORT || 5000;
const WARN = parseInt(process.env.WARN_MINUTES) || 120;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, '../frontend/index.html')));

// ════════════════════════════════════════════════════════════
// MongoDB
// ════════════════════════════════════════════════════════════
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('✅  MongoDB connected:', process.env.MONGO_URI))
  .catch(err => { console.error('❌  MongoDB error:', err.message); process.exit(1); });

// ════════════════════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════════════════════
function toView(seat) {
  const elapsed = seat.occupant?.startTime
    ? Math.floor((Date.now() - new Date(seat.occupant.startTime).getTime()) / 60000) : 0;
  return {
    seatId: seat.seatId, zone: seat.zone, status: seat.status,
    occupant: seat.occupant, elapsed, isOvertime: elapsed >= WARN,
  };
}

async function getStats() {
  const seats = await Seat.find();
  const now   = Date.now();
  return {
    total:     seats.length,
    available: seats.filter(s => s.status === 'available').length,
    occupied:  seats.filter(s => s.status === 'occupied').length,
    hogged:    seats.filter(s => s.status === 'hogged').length,
    overtime:  seats.filter(s => s.occupant?.startTime &&
      (now - new Date(s.occupant.startTime).getTime()) / 60000 >= WARN).length,
  };
}

async function broadcastAll() {
  const seats = await Seat.find().sort('seatId');
  io.emit('seats:update', seats.map(toView));
  io.emit('stats:update', await getStats());
}

async function sendSnapshot(socket) {
  const seats = await Seat.find().sort('seatId');
  socket.emit('seats:update', seats.map(toView));
  socket.emit('stats:update', await getStats());
  socket.emit('clients:count', io.engine.clientsCount);
}

// ════════════════════════════════════════════════════════════
// Socket.io
// ════════════════════════════════════════════════════════════
io.on('connection', async (socket) => {
  console.log(`🔌  connect   ${socket.id}  (total: ${io.engine.clientsCount})`);
  io.emit('clients:count', io.engine.clientsCount);
  await sendSnapshot(socket);

  socket.on('seat:book', async ({ seatId, token }, cb = () => {}) => {
    try {
      const user = verifyToken(token);
      const seat = await Seat.findOne({ seatId });
      if (!seat)                       return cb({ ok: false, message: 'Ghế không tồn tại' });
      if (seat.status !== 'available') return cb({ ok: false, message: 'Ghế không còn trống' });
      seat.status   = 'occupied';
      seat.occupant = { userId: user.id, studentId: user.studentId || user.username,
        fullName: user.fullName || user.username, startTime: new Date() };
      await seat.save();
      await SeatLog.create({ seatId, action: 'occupied', userId: user.id,
        studentId: user.studentId, fullName: user.fullName });
      await broadcastAll();
      io.emit('seat:notification', { type: 'book', seatId,
        message: `Ghế ${seatId} vừa được đặt bởi ${user.fullName || user.username}` });
      cb({ ok: true, message: `Đã đặt ghế ${seatId} thành công` });
    } catch (err) { cb({ ok: false, message: err.message }); }
  });

  socket.on('seat:release', async ({ seatId, token, note = '' }, cb = () => {}) => {
    try {
      const user = verifyToken(token);
      const seat = await Seat.findOne({ seatId });
      if (!seat || seat.status === 'available') return cb({ ok: false, message: 'Ghế đã trống rồi' });
      const isOwner = seat.occupant?.userId?.toString() === user.id;
      const isAdmin = user.role === 'admin';
      if (!isOwner && !isAdmin) return cb({ ok: false, message: 'Không có quyền giải phóng ghế này' });
      const elapsed = seat.occupant?.startTime
        ? Math.floor((Date.now() - new Date(seat.occupant.startTime).getTime()) / 60000) : 0;
      await SeatLog.create({ seatId,
        action: isAdmin && !isOwner ? 'force_released' : 'released',
        userId: seat.occupant?.userId, studentId: seat.occupant?.studentId,
        fullName: seat.occupant?.fullName, duration: elapsed, note });
      seat.status   = 'available';
      seat.occupant = { userId: null, studentId: null, fullName: null, startTime: null };
      await seat.save();
      await broadcastAll();
      io.emit('seat:notification', { type: 'release', seatId, message: `Ghế ${seatId} vừa trống` });
      cb({ ok: true });
    } catch (err) { cb({ ok: false, message: err.message }); }
  });

  socket.on('seat:report', async ({ seatId, token, note = '' }, cb = () => {}) => {
    try {
      const user = verifyToken(token);
      await SeatLog.create({ seatId, action: 'reported', userId: user.id,
        studentId: user.studentId, fullName: user.fullName,
        note: note || 'Báo cáo giữ chỗ trái phép' });
      io.emit('seat:notification', { type: 'report', seatId,
        message: `Ghế ${seatId} bị báo cáo bởi ${user.fullName || user.username}` });
      cb({ ok: true });
    } catch (err) { cb({ ok: false, message: err.message }); }
  });

  socket.on('admin:setSeat', async ({ seatId, status, studentId, fullName, token }, cb = () => {}) => {
    try {
      const user = verifyToken(token);
      if (user.role !== 'admin') return cb({ ok: false, message: 'Chỉ admin mới có quyền' });
      const seat = await Seat.findOne({ seatId });
      if (!seat) return cb({ ok: false, message: 'Ghế không tồn tại' });
      seat.status   = status;
      seat.occupant = status !== 'available'
        ? { userId: null, studentId: studentId || null, fullName: fullName || null, startTime: new Date() }
        : { userId: null, studentId: null, fullName: null, startTime: null };
      await seat.save();
      await broadcastAll();
      cb({ ok: true });
    } catch (err) { cb({ ok: false, message: err.message }); }
  });

  socket.on('seats:refresh', async () => { await sendSnapshot(socket); });

  socket.on('disconnect', () => {
    console.log(`🔌  disconnect ${socket.id}  (total: ${io.engine.clientsCount})`);
    io.emit('clients:count', io.engine.clientsCount);
  });
});

// ════════════════════════════════════════════════════════════
// Overtime watchdog — broadcast liên tục mỗi 30 giây
// ════════════════════════════════════════════════════════════
setInterval(async () => {
  const seats = await Seat.find({ status: { $ne: 'available' } });
  const now   = Date.now();
  const overdue = seats.filter(s =>
    s.occupant?.startTime &&
    (now - new Date(s.occupant.startTime).getTime()) / 60000 >= WARN
  );
  io.emit('overtime:list', overdue.map(s => ({
    seatId: s.seatId, zone: s.zone,
    studentId: s.occupant?.studentId, fullName: s.occupant?.fullName,
    startTime: s.occupant?.startTime,
    minutes: Math.floor((now - new Date(s.occupant.startTime).getTime()) / 60000),
  })));
  if (overdue.length > 0) {
    overdue.forEach(s => {
      const mins = Math.floor((now - new Date(s.occupant.startTime).getTime()) / 60000);
      console.log(`⚠️  Overtime: ${s.seatId} — ${s.occupant?.fullName} (${mins} phút)`);
    });
    await broadcastAll();
  }
}, 30 * 1000);

// ════════════════════════════════════════════════════════════
// AUTH
// ════════════════════════════════════════════════════════════
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ message: 'Thiếu tài khoản hoặc mật khẩu' });

    const admin = await Admin.findOne({ username });
    if (admin) {
      const match = await bcrypt.compare(password, admin.password);
      if (!match) return res.status(401).json({ message: 'Mật khẩu không đúng' });
      const token = jwt.sign(
        { id: admin._id, username: admin.username, role: 'admin', fullName: admin.fullName },
        process.env.JWT_SECRET, { expiresIn: '8h' }
      );
      return res.json({ token,
        user: { id: admin._id, username: admin.username, role: 'admin', fullName: admin.fullName } });
    }

    const user = await User.findOne({ username });
    if (!user) return res.status(401).json({ message: 'Tài khoản không tồn tại' });
    if (!user.isActive) return res.status(403).json({ message: 'Tài khoản đã bị khoá' });
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ message: 'Mật khẩu không đúng' });
    const token = jwt.sign(
      { id: user._id, username: user.username, role: 'student',
        fullName: user.fullName, studentId: user.studentId },
      process.env.JWT_SECRET, { expiresIn: '8h' }
    );
    return res.json({ token,
      user: { id: user._id, username: user.username, role: 'student',
        fullName: user.fullName, studentId: user.studentId } });

  } catch (err) { res.status(500).json({ message: err.message }); }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { fullName, studentId, username, password, email = '' } = req.body;
    if (!fullName || !studentId || !username || !password)
      return res.status(400).json({ message: 'Vui lòng điền đầy đủ thông tin' });
    if (password.length < 6)
      return res.status(400).json({ message: 'Mật khẩu phải có ít nhất 6 ký tự' });
    const existing = await User.findOne({ $or: [{ username }, { studentId }] });
    if (existing) {
      const field = existing.username === username ? 'Tên đăng nhập' : 'Mã sinh viên';
      return res.status(409).json({ message: `${field} đã tồn tại` });
    }
    const hashed = await bcrypt.hash(password, 10);
    const user   = await User.create({ fullName, studentId, username, password: hashed, email });
    res.status(201).json({ message: 'Đăng ký thành công',
      user: { id: user._id, username: user.username, fullName: user.fullName, studentId: user.studentId } });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

app.get('/api/auth/me', auth, async (req, res) => {
  if (req.user.role === 'admin') {
    const admin = await Admin.findById(req.user.id).select('-password');
    return res.json(admin);
  }
  const user = await User.findById(req.user.id).select('-password');
  res.json(user);
});

// ════════════════════════════════════════════════════════════
// SEATS
// ════════════════════════════════════════════════════════════
app.get('/api/seats',       async (req, res) => { res.json((await Seat.find().sort('seatId')).map(toView)); });
app.get('/api/seats/stats', async (req, res) => { res.json(await getStats()); });

// ════════════════════════════════════════════════════════════
// ADMIN — quản lý tài khoản admins
// ════════════════════════════════════════════════════════════
app.get('/api/admin/admins', auth, adminOnly, async (req, res) => {
  const admins = await Admin.find().select('-password').sort({ createdAt: -1 });
  res.json(admins);
});

app.post('/api/admin/admins', auth, adminOnly, async (req, res) => {
  try {
    const { username, password, fullName, email = '' } = req.body;
    if (!username || !password || !fullName)
      return res.status(400).json({ message: 'Thiếu thông tin bắt buộc' });
    if (password.length < 6)
      return res.status(400).json({ message: 'Mật khẩu phải có ít nhất 6 ký tự' });
    if (await Admin.findOne({ username }))
      return res.status(409).json({ message: 'Tên đăng nhập đã tồn tại' });
    const admin = await Admin.create({ username, password: await bcrypt.hash(password, 10), fullName, email });
    res.status(201).json({ message: 'Đã tạo admin mới',
      admin: { id: admin._id, username: admin.username, fullName: admin.fullName, email: admin.email } });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

app.patch('/api/admin/admins/:id', auth, adminOnly, async (req, res) => {
  try {
    const { fullName, email, password } = req.body;
    const update = {};
    if (fullName !== undefined) update.fullName = fullName;
    if (email    !== undefined) update.email    = email;
    if (password) {
      if (password.length < 6) return res.status(400).json({ message: 'Mật khẩu phải có ít nhất 6 ký tự' });
      update.password = await bcrypt.hash(password, 10);
    }
    const admin = await Admin.findByIdAndUpdate(req.params.id, update, { new: true }).select('-password');
    if (!admin) return res.status(404).json({ message: 'Admin không tồn tại' });
    res.json({ message: 'Đã cập nhật', admin });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

app.delete('/api/admin/admins/:id', auth, adminOnly, async (req, res) => {
  try {
    if (req.user.id === req.params.id)
      return res.status(400).json({ message: 'Không thể xoá tài khoản đang đăng nhập' });
    const admin = await Admin.findByIdAndDelete(req.params.id);
    if (!admin) return res.status(404).json({ message: 'Admin không tồn tại' });
    res.json({ message: `Đã xoá admin ${admin.username}` });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// ════════════════════════════════════════════════════════════
// ADMIN — quản lý tài khoản users (sinh viên)
// ════════════════════════════════════════════════════════════
app.get('/api/admin/users', auth, adminOnly, async (req, res) => {
  const users = await User.find().select('-password').sort({ createdAt: -1 });
  res.json(users);
});

app.post('/api/admin/users', auth, adminOnly, async (req, res) => {
  try {
    const { fullName, studentId, username, password, email = '' } = req.body;
    if (!fullName || !studentId || !username || !password)
      return res.status(400).json({ message: 'Thiếu thông tin bắt buộc' });
    if (password.length < 6)
      return res.status(400).json({ message: 'Mật khẩu phải có ít nhất 6 ký tự' });
    const exists = await User.findOne({ $or: [{ username }, { studentId }] });
    if (exists) {
      const field = exists.username === username ? 'Tên đăng nhập' : 'Mã sinh viên';
      return res.status(409).json({ message: `${field} đã tồn tại` });
    }
    const user = await User.create({ fullName, studentId, username,
      password: await bcrypt.hash(password, 10), email });
    res.status(201).json({ message: 'Đã tạo tài khoản sinh viên',
      user: { id: user._id, username: user.username, fullName: user.fullName, studentId: user.studentId } });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

app.patch('/api/admin/users/:id', auth, adminOnly, async (req, res) => {
  try {
    const { fullName, studentId, email, password, isActive } = req.body;
    const update = {};
    if (fullName  !== undefined) update.fullName  = fullName;
    if (studentId !== undefined) update.studentId = studentId;
    if (email     !== undefined) update.email     = email;
    if (isActive  !== undefined) update.isActive  = isActive;
    if (password) {
      if (password.length < 6) return res.status(400).json({ message: 'Mật khẩu phải có ít nhất 6 ký tự' });
      update.password = await bcrypt.hash(password, 10);
    }
    const user = await User.findByIdAndUpdate(req.params.id, update, { new: true }).select('-password');
    if (!user) return res.status(404).json({ message: 'Sinh viên không tồn tại' });
    res.json({ message: 'Đã cập nhật', user });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

app.delete('/api/admin/users/:id', auth, adminOnly, async (req, res) => {
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ message: 'Sinh viên không tồn tại' });
    res.json({ message: `Đã xoá tài khoản ${user.username}` });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

app.patch('/api/admin/users/:id/toggle', auth, adminOnly, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'Sinh viên không tồn tại' });
    user.isActive = !user.isActive;
    await user.save();
    res.json({ message: `Tài khoản ${user.username} đã ${user.isActive ? 'mở khoá' : 'bị khoá'}`,
      isActive: user.isActive });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// ════════════════════════════════════════════════════════════
// LOGS
// ════════════════════════════════════════════════════════════
app.get('/api/admin/logs', auth, adminOnly, async (req, res) => {
  const { limit = 50, seatId, action } = req.query;
  const filter = {};
  if (seatId) filter.seatId = seatId;
  if (action) filter.action = action;
  const logs = await SeatLog.find(filter).sort({ createdAt: -1 }).limit(parseInt(limit));
  res.json(logs);
});

// ════════════════════════════════════════════════════════════
// IoT — nhận dữ liệu từ ESP32 + Load Cell
// ════════════════════════════════════════════════════════════
app.post('/api/iot/seat', async (req, res) => {
  try {
    if (req.headers['x-iot-token'] !== process.env.IOT_TOKEN)
      return res.status(401).json({ message: 'Invalid IoT token' });
    const { seatId, status, weight } = req.body;
    if (!seatId || !status)
      return res.status(400).json({ message: 'Thiếu seatId hoặc status' });
    if (!['available', 'occupied', 'hogged'].includes(status))
      return res.status(400).json({ message: 'Status không hợp lệ' });
    const seat = await Seat.findOne({ seatId });
    if (!seat) return res.status(404).json({ message: `Ghế ${seatId} không tồn tại` });

    if (seat.status !== status) {
      const prev = seat.status;
      if (status === 'available') {
        const elapsed = seat.occupant?.startTime
          ? Math.floor((Date.now() - new Date(seat.occupant.startTime).getTime()) / 60000) : 0;
        await SeatLog.create({ seatId, action: 'released',
          studentId: seat.occupant?.studentId, fullName: seat.occupant?.fullName,
          duration: elapsed, weight: weight ?? null, note: 'Auto release by IoT' });
        seat.occupant = { userId: null, studentId: null, fullName: null, startTime: null };
      } else if (status === 'occupied' && prev === 'available') {
        seat.occupant = { userId: null, studentId: 'IoT', fullName: 'Chưa xác định', startTime: new Date() };
        await SeatLog.create({ seatId, action: 'occupied', weight: weight ?? null, note: 'Detected by IoT' });
      } else if (status === 'hogged') {
        if (!seat.occupant?.startTime)
          seat.occupant = { userId: null, studentId: null, fullName: null, startTime: new Date() };
        await SeatLog.create({ seatId, action: 'reported', weight: weight ?? null, note: 'Hogged by IoT' });
      }
      seat.status = status;
      await seat.save();
      await broadcastAll();
      io.emit('seat:notification', {
        type: status === 'available' ? 'release' : 'book', seatId,
        message: status === 'available' ? `🪑 Ghế ${seatId} vừa trống (IoT)`
          : status === 'hogged' ? `🎒 Ghế ${seatId} có đồ vật (IoT)`
          : `👤 Ghế ${seatId} vừa có người (IoT)`,
      });
      console.log(`📡 IoT [${seatId}] ${prev} → ${status} | ${weight ?? '?'}g`);
    }
    res.json({ ok: true, seatId, status, weight });
  } catch (err) { console.error('IoT error:', err.message); res.status(500).json({ message: err.message }); }
});

// GET /api/health
app.get('/api/health', (req, res) =>
  res.json({ status: 'ok', clients: io.engine.clientsCount, time: new Date().toISOString() })
);

server.listen(PORT, () => {
  console.log(`🚀  Server    http://localhost:${PORT}`);
  console.log(`🔌  Socket.io ws://localhost:${PORT}`);
  console.log(`⚠️  Warn after ${WARN} minutes`);
});