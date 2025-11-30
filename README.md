# SKS E-Commerce Server

This is the backend server for the **SKS E-Commerce Platform**, built with **Node.js**, **Express**, **MongoDB**, **JWT Authentication**, and **SSLCommerz** payment integration.

The server handles user authentication, product management, orders, payments, admin operations, and security hardening.

---

## Features

- Express server with modular API structure
- MongoDB database with multiple collections:

  - users
  - products
  - settings
  - orders

- JWT authentication with HTTP-only cookies
- Role-based access (User, Admin, Moderator)
- SSLCommerz payment gateway (Online payment)
- COD order system
- Secure middleware:

  - CORS
  - Helmet
  - express-mongo-sanitize
  - Cookie Parser

- Product search, filtering, home products, and category-wise results
- Admin dashboard APIs (orders, products, stats)
- Order tracking for customers

---

## Tech Stack

- **Node.js**
- **Express.js**
- **MongoDB**
- **JWT**
- **SSLCommerz Payment Gateway**
- **Helmet + express-mongo-sanitize**
- **dotenv**

---

## Links:

- **Web:** [https://mrirakib-sks-web-test.netlify.app/](https://mrirakib-sks-web-test.netlify.app/)
- **Repo:** [https://github.com/mrirakib04/sks-web](https://github.com/mrirakib04/sks-web)

---

## Environment Variables

Create a `.env` file:

```
PORT=2001
DB_USER=your_db_username
DB_ACCESS=your_db_password
DB_NAME=your_database_name

ACCESS_TOKEN_SECRET=your_jwt_secret_key

SSL_STORE_ID=your_sslcommerz_store_id
SSL_STORE_PASS=your_sslcommerz_store_password

SERVER_URL=http://localhost:2001
CLIENT_URL=http://localhost:5173
```

---

## Install Dependencies

```
npm install
```

---

## Start the Server

```
node index.js
```

---

## API Overview

### Authentication

- POST `/jwt` — generate login token
- POST `/logout` — clear token

### Payments (SSLCommerz)

- POST `/orders/ssl` — initiate payment
- POST `/orders/ssl/success`
- POST `/orders/ssl/fail`
- POST `/orders/ssl/cancel`

### COD Orders

- POST `/orders/cod` — place cash-on-delivery order

### Public APIs

- GET `/products` — all products (optional category filter)
- GET `/product/:id` — single product
- GET `/products/search/:keyword` — keyword search
- GET `/home/products` — latest 12 items
- GET `/orders/:orderId` — get order details
- GET `/orders/track/:id` — track order

### User APIs

- GET `/user/:email` — user info
- GET `/orders/my/:email` — user’s all orders (JWT required)

### Admin/Moderator APIs

(Requires JWT and role check)

- GET `/admin/home/order/stats` — last 10 days order stats
- GET `/admin/orders` — all orders
- GET `/admin/products` — product list with filters
- GET `/users/:role` — users by role
- Many more as implemented in the code

---

## Security

This server uses:

- `helmet` — secure HTTP headers
- `express-mongo-sanitize` — blocks MongoDB injection
- HTTP-only JWT cookies
- Strict role-based verification

---

## Author

**Md. Rakibul Islam Rakib**
