# 📚 Smart Library — Node.js + Socket.io + MongoDB

## Cấu trúc
```
smart-library-socket/
├── backend/
│   ├── server.js        # Express + Socket.io server
│   ├── models.js        # Mongoose models: User, Seat, SeatLog
│   ├── middleware.js    # JWT authentication middleware
│   ├── seed.js          # Dữ liệu mẫu/demo
│   ├── .env             # Environment variables
│   └── package.json

└── frontend/
    ├── socket.js        # Socket + Auth helpers + REST API calls
    ├── login.html       # Đăng nhập
    ├── register.html    # Đăng ký tài khoản
    ├── index.html       # Sơ đồ ghế realtime cho người dùng
    ├── admin.html       # Trang quản trị realtime
    └── accounts.html    # Quản lý tài khoản
```

---

## ⚙️ Yêu cầu
- **Node.js** >= 16
- **MongoDB** Community >= 6  →  https://www.mongodb.com/try/download/community

---

## 🚀 Chạy nhanh

```bash
# 1. Cài dependencies
cd backend
npm install

# 2. Seed dữ liệu demo
npm run seed

# 3. Khởi động server
npm run dev
# → http://localhost:5000  (HTTP + WebSocket)
```

Mở `frontend/login.html` bằng trình duyệt (hoặc Live Server trong VSCode).

---

## 🔌 Socket.io Events

### Client → Server (emit)
| Event | Payload | Mô tả |
|-------|---------|-------|
| `seat:book` | `{ seatId, token }` | Đặt ghế |
| `seat:release` | `{ seatId, token, note? }` | Rời ghế |
| `seat:report` | `{ seatId, token, note? }` | Báo cáo giữ chỗ |
| `admin:setSeat` | `{ seatId, status, token, ... }` | Admin chỉnh thủ công |
| `seats:refresh` | — | Yêu cầu snapshot mới |

### Server → Client (broadcast)
| Event | Payload | Mô tả |
|-------|---------|-------|
| `seats:update` | `Seat[]` | Toàn bộ danh sách ghế |
| `stats:update` | `{ total, available, occupied, hogged, overtime }` | Thống kê |
| `seat:notification` | `{ type, seatId, message }` | Thông báo đặt/trả ghế |
| `seat:overtime` | `{ seatId, fullName, message }` | Cảnh báo quá giờ |
| `clients:count` | `number` | Số client đang kết nối |

---

## 🔑 Tài khoản demo
| Tài khoản | Mật khẩu | Vai trò |
|-----------|----------|---------|
| `admin` | `admin123` | Admin |
| `SV12345` | `123456` | Sinh viên |
| `SV98761` | `123456` | Sinh viên |

---

## 🌐 Dùng MongoDB Atlas (cloud miễn phí)
Thay `MONGO_URI` trong `.env`:
```
MONGO_URI=mongodb+srv://<user>:<pass>@cluster0.xxxxx.mongodb.net/smart_library
```
