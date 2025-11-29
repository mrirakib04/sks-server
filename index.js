import express from "express";
import cors from "cors";
import { MongoClient, ObjectId, ServerApiVersion } from "mongodb";
import cookieParser from "cookie-parser";
import mongoSanitize from "express-mongo-sanitize";
import helmet from "helmet";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import SSLCommerzPayment from "sslcommerz-lts";
dotenv.config();

const port = process.env.PORT || 2001;
const app = express();

const sanitize = mongoSanitize.sanitize;

// middleware
app.use(
  cors({
    origin: ["https://mrirakib-sks-web-test.netlify.app"],
    credentials: true,
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use((req, res, next) => {
  req.body && sanitize(req.body);
  req.params && sanitize(req.params);
  req.query && sanitize(req.query);
  next();
});
app.use(helmet());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_ACCESS}@cluster0.bfqzn.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    // await client.connect();
    // // Send a ping to confirm a successful connection
    // await client.db("admin").command({ ping: 1 });
    // console.log(
    //   "Pinged your deployment. You successfully connected to MongoDB!"
    // );

    // Connections
    const database = client.db(process.env.DB_NAME);
    const usersCollection = database.collection("users");
    const productsCollection = database.collection("products");
    const settingsCollection = database.collection("settings");
    const ordersCollection = database.collection("orders");

    // check points
    const verifyJWT = (req, res, next) => {
      const token = req.cookies?.token;
      if (!token) return res.status(401).json({ message: "Unauthorized" });

      jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, (err, decoded) => {
        if (err) return res.status(403).json({ message: "Forbidden" });
        req.user = decoded;
        next();
      });
    };
    const verifyAdmin = async (req, res, next) => {
      const email = req.user?.email;
      console.log("user", req?.user);
      if (!email) return res.status(401).json({ message: "Unauthorized" });

      const user = await usersCollection.findOne({ email });
      console.log("user", user);
      if (user?.role !== "admin") {
        return res.status(403).json({ message: "Forbidden" });
      }
      next();
    };
    const verifyAdminOrModerator = async (req, res, next) => {
      const email = req.user?.email;
      console.log("Logged-in user info:", req.user);
      if (!email) return res.status(401).json({ message: "Unauthorized" });

      const user = await usersCollection.findOne({ email });
      console.log("Fetched user from DB:", user);

      if (!user || (user.role !== "admin" && user.role !== "moderator")) {
        return res
          .status(403)
          .json({ message: "Forbidden: Admin or Moderator only" });
      }

      next();
    };

    // jwt
    // jwt related api
    app.post("/jwt", async (req, res) => {
      const user = req.body;
      const token = jwt.sign(user, process.env.ACCESS_TOKEN_SECRET, {
        expiresIn: "1h",
      });
      res
        .cookie("token", token, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "None",
          maxAge: 60 * 60 * 1000,
        })
        .send({ success: true });
    });
    app.post("/logout", async (req, res) => {
      res
        .clearCookie("token", {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "None",
        })
        .send({ success: true });
    });

    // payment related api
    // initiate SSL payment
    app.post("/orders/ssl", async (req, res) => {
      try {
        const { cart, totalPrice, deliveryFee, netTotal, ...customer } =
          req.body;

        // basic validation
        if (
          !customer.name ||
          !customer.email ||
          !customer.phone ||
          !customer.address ||
          !customer.city ||
          !customer.state ||
          !customer.postcode
        ) {
          return res
            .status(400)
            .json({ message: "Missing required customer info" });
        }

        if (!cart || !cart.length) {
          return res.status(400).json({ message: "Cart is empty" });
        }
        const newOrder = {
          customer,
          cart,
          totalPrice,
          deliveryFee,
          netTotal,
          paymentInfo: {
            transactionId: null,
            cardType: null,
            bankTranId: null,
            status: "unpaid",
          },
          paymentStatus: "unpaid",
          orderStatus: "pending",
          method: "SSL",
          createdAt: new Date(),
        };

        const result = await ordersCollection.insertOne(newOrder);
        const orderId = result.insertedId.toHexString();

        const tran_id = Date.now().toString();

        const data = {
          total_amount: netTotal,
          currency: "BDT",
          tran_id,
          success_url: `${process.env.SERVER_URL}/orders/ssl/success`,
          fail_url: `${process.env.SERVER_URL}/orders/ssl/fail`,
          cancel_url: `${process.env.SERVER_URL}/orders/ssl/cancel`,
          ipn_url: `${process.env.SERVER_URL}/orders/ssl/ipn`,

          // customer info (official fields)
          cus_name: customer.name,
          cus_email: customer.email,
          cus_add1: customer.address,
          cus_add2: customer.address,
          cus_city: customer.city,
          cus_state: customer.state,
          cus_postcode: customer.postcode,
          cus_country: customer.country || "Bangladesh",
          cus_phone: customer.phone,
          cus_fax: customer.phone,

          // shipping info (official fields)
          ship_name: customer.name,
          ship_add1: customer.address,
          ship_add2: customer.address,
          ship_city: customer.city,
          ship_state: customer.state,
          ship_postcode: customer.postcode,
          ship_country: customer.country || "Bangladesh",

          // product info (official fields)
          shipping_method: "Courier",
          product_name: "E-commerce Order",
          product_category: "General",
          product_profile: "general",

          // custom field for saving order info
          value_a: orderId,
        };

        const sslcz = new SSLCommerzPayment(
          process.env.SSL_STORE_ID,
          process.env.SSL_STORE_PASS,
          false // sandbox: true, live: false
        );

        const apiResponse = await sslcz.init(data);

        if (apiResponse?.GatewayPageURL) {
          return res.json({ redirectUrl: apiResponse.GatewayPageURL });
        } else {
          return res.status(500).json({
            message: "SSLCommerz initiation failed",
            response: apiResponse,
          });
        }
      } catch (error) {
        console.error("SSL Payment Error:", error);
        res.status(500).json({ message: "Server error", error: error.message });
      }
    });

    // SSLCommerz success callback
    app.post("/orders/ssl/success", async (req, res) => {
      try {
        const data = req.body;
        const id = data.value_a;

        const updateDoc = {
          $set: {
            paymentInfo: {
              transactionId: data.tran_id,
              cardType: data.card_type,
              bankTranId: data.bank_tran_id,
              status: data.status,
            },
            paymentStatus: "paid",
            orderStatus: "pending",
          },
        };
        const filter = { _id: new ObjectId(id) };

        await ordersCollection.updateOne(filter, updateDoc);

        res.redirect(`${process.env.CLIENT_URL}/order-success?orderId=${id}`);
      } catch (error) {
        console.error("SSL Success Error:", error);
        res.status(500).send("Server error: " + error.message);
      }
    });

    // SSLCommerz Fail callback
    app.post("/orders/ssl/fail", (req, res) => {
      res.redirect(`${process.env.CLIENT_URL}/order-fail`);
    });
    // SSLCommerz Cancel callback
    app.post("/orders/ssl/cancel", (req, res) => {
      res.redirect(`${process.env.CLIENT_URL}/order-cancel`);
    });

    // COD order (Cash on Delivery)
    app.post("/orders/cod", async (req, res) => {
      try {
        const { cart, totalPrice, deliveryFee, netTotal, ...customer } =
          req.body;

        // Validate
        if (
          !customer.name ||
          !customer.email ||
          !customer.phone ||
          !customer.address ||
          !customer.city ||
          !customer.state ||
          !customer.postcode
        ) {
          return res
            .status(400)
            .json({ message: "Missing required customer info" });
        }
        if (!cart || !cart.length) {
          return res.status(400).json({ message: "Cart is empty" });
        }

        const newOrder = {
          customer,
          cart,
          totalPrice,
          deliveryFee,
          netTotal,
          paymentInfo: {
            transactionId: null,
            cardType: null,
            bankTranId: null,
            status: "pending",
          },
          paymentStatus: "pending",
          orderStatus: "pending",
          method: "COD",
          createdAt: new Date(),
        };

        const result = await ordersCollection.insertOne(newOrder);

        res.status(201).json({
          success: true,
          message: "Order placed successfully",
          orderId: result.insertedId.toHexString(),
        });
      } catch (error) {
        console.error("COD Order Error:", error);
        res.status(500).json({ message: "Server error", error: error.message });
      }
    });

    // Reading
    // user
    app.get("/user/:email", async (req, res) => {
      const email = req.params.email;
      const query = { email: email };
      const result = await usersCollection.findOne(query);
      res.send(result);
    });
    // Products Reading API
    app.get("/products", async (req, res) => {
      try {
        const { category } = req.query;

        let query = {};
        if (category) {
          // case-insensitive match, trim spaces
          query = { category: { $regex: new RegExp(`^${category}$`, "i") } };
        }

        const products = await productsCollection.find(query).toArray();

        res.send(products);
      } catch (error) {
        console.error("Error fetching products:", error);
        res.status(500).send({ message: "Failed to fetch products" });
      }
    });
    // Get a specific order by orderId
    app.get("/orders/:orderId", async (req, res) => {
      const { orderId } = req.params;

      if (!orderId) {
        return res.status(400).json({ message: "Order ID is required" });
      }

      try {
        const order = await ordersCollection.findOne({
          _id: new ObjectId(orderId),
        });

        if (!order) {
          return res.status(404).json({ message: "Order not found" });
        }

        res.json(order);
      } catch (error) {
        console.error("Error fetching order:", error);
        res.status(500).json({ message: "Server error", error: error.message });
      }
    });
    // Track Order API
    app.get("/orders/track/:id", async (req, res) => {
      try {
        const id = req.params.id;

        // check if valid ObjectId
        if (!ObjectId.isValid(id)) {
          return res.status(400).send({ error: "Invalid order ID" });
        }

        const order = await ordersCollection.findOne({ _id: new ObjectId(id) });

        if (!order) {
          return res.status(404).send({ error: "Order not found" });
        }

        res.send(order);
      } catch (err) {
        console.error("Error fetching order:", err);
        res.status(500).send({ error: "Failed to fetch order" });
      }
    });
    // Search Products by name (case-insensitive)
    app.get("/products/search/:keyword", async (req, res) => {
      try {
        const keyword = req.params.keyword;

        if (!keyword || keyword.trim() === "") {
          return res.status(400).send({ error: "Search keyword required" });
        }

        const result = await productsCollection
          .find({
            name: { $regex: keyword, $options: "i" }, // case-insensitive search
          })
          .sort({ createdAt: -1 })
          .toArray();

        res.send(result);
      } catch (err) {
        console.error("Error searching products:", err);
        res.status(500).send({ error: "Failed to search products" });
      }
    });
    // Get single product by ID
    app.get("/product/:id", async (req, res) => {
      try {
        const id = req.params.id;

        if (!ObjectId.isValid(id)) {
          return res.status(400).send({ error: "Invalid product ID" });
        }

        const product = await productsCollection.findOne({
          _id: new ObjectId(id),
        });

        if (!product) {
          return res.status(404).send({ error: "Product not found" });
        }

        res.send(product);
      } catch (err) {
        console.error("Error fetching product:", err);
        res.status(500).send({ error: "Failed to fetch product" });
      }
    });
    // Get latest 12 products for homepage
    app.get("/home/products", async (req, res) => {
      try {
        const products = await productsCollection
          .find({})
          .sort({ postedDate: -1 }) // latest first
          .limit(12) // only 12 products
          .toArray();

        res.send(products);
      } catch (err) {
        console.error("Error fetching home products:", err);
        res.status(500).send({ error: "Failed to fetch home products" });
      }
    });

    // settings
    app.get("/settings/:type", async (req, res) => {
      const settingType = req.params.type;
      const query = { settingFor: settingType };
      const result = await settingsCollection
        .find(query)
        .sort({ index: 1 })
        .toArray();
      res.send(result);
    });

    // private
    // Get all orders for a specific user (My Orders)
    app.get("/orders/my/:email", verifyJWT, async (req, res) => {
      try {
        const email = req.params.email;

        if (!email) {
          return res.status(400).send({ error: "Email is required" });
        }

        // ওই ইউজারের সব অর্ডার খুঁজে বের করা
        const result = await ordersCollection
          .find({ "customer.email": email })
          .sort({ createdAt: -1 }) // latest first
          .toArray();

        res.send(result);
      } catch (err) {
        console.error("Error fetching my orders:", err);
        res.status(500).send({ error: "Failed to fetch orders" });
      }
    });

    // Admin Reading APIs
    // admin role check
    app.get("/users/:role", verifyJWT, verifyAdmin, async (req, res) => {
      const role = req.params.role;
      const query = { role: role };
      const result = await usersCollection.find(query).toArray();
      res.send(result);
    });
    // admin home stats
    app.get(
      "/admin/home/order/stats",
      verifyJWT,
      verifyAdminOrModerator,
      async (req, res) => {
        try {
          const today = new Date();
          const last10Days = new Date();
          last10Days.setDate(today.getDate() - 9); // আজ + গত 9 দিন

          const pipeline = [
            {
              $match: {
                createdAt: { $gte: last10Days },
              },
            },
            {
              $group: {
                _id: {
                  day: {
                    $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
                  },
                  method: "$method",
                },
                count: { $sum: 1 },
              },
            },
            {
              $group: {
                _id: "$_id.day",
                methods: {
                  $push: { method: "$_id.method", count: "$count" },
                },
              },
            },
            { $sort: { _id: 1 } },
          ];

          const result = await ordersCollection.aggregate(pipeline).toArray();

          // Mongo থেকে পাওয়া ডেটাকে easy lookup বানাই
          const lookup = {};
          result.forEach((item) => {
            const obj = { cod: 0, ssl: 0 };
            item.methods.forEach((m) => {
              if (m.method?.toLowerCase() === "cod") obj.cod = m.count;
              if (m.method?.toLowerCase() === "ssl") obj.ssl = m.count;
            });
            lookup[item._id] = obj;
          });

          // এখন ১০ দিনের লিস্ট বানাই
          const days = [];
          for (let i = 0; i < 10; i++) {
            const d = new Date(last10Days);
            d.setDate(last10Days.getDate() + i);
            const dayStr = d.toISOString().split("T")[0]; // YYYY-MM-DD
            days.push(dayStr);
          }

          // Final formatted array বানানো
          const formatted = days.map((day) => ({
            day,
            cod: lookup[day]?.cod || 0,
            ssl: lookup[day]?.ssl || 0,
          }));

          res.json(formatted);
        } catch (err) {
          console.error("Error in /orders/stats:", err);
          res.status(500).json({ error: err.message });
        }
      }
    );
    // Admin Orders API
    app.get(
      "/admin/orders",
      verifyJWT,
      verifyAdminOrModerator,
      async (req, res) => {
        try {
          const orders = await ordersCollection
            .find({})
            .sort({ createdAt: -1 })
            .toArray();

          res.json(orders);
        } catch (err) {
          console.error("Error fetching orders:", err);
          res.status(500).json({ error: err.message });
        }
      }
    );
    // All Products for Admin
    app.get(
      "/admin/products",
      verifyJWT,
      verifyAdminOrModerator,
      async (req, res) => {
        try {
          const { sort, search, category } = req.query;

          let query = {};
          let sortOption = {};

          // 🔎 Search (name / category)
          if (search) {
            query = {
              $or: [
                { name: { $regex: search, $options: "i" } },
                { category: { $regex: search, $options: "i" } },
              ],
            };
          }

          // 🔹 Category filter
          if (category && category !== "all") {
            query.category = category;
          }

          // 🔹 Sorting
          if (sort === "latest") {
            sortOption.postedDate = -1; // newest first
          } else if (sort === "price-low-high") {
            sortOption.discountedPrice = 1;
          } else if (sort === "price-high-low") {
            sortOption.discountedPrice = -1;
          } else if (sort === "discount") {
            sortOption.discount = -1;
          }

          const products = await productsCollection
            .find(query)
            .sort(sortOption)
            .toArray();

          res.send(products);
        } catch (err) {
          console.error("Error fetching admin products:", err);
          res.status(500).send({ error: "Failed to fetch products" });
        }
      }
    );
    // Get Single Product (Admin)
    app.get(
      "/admin/product/get/:id",
      verifyJWT,
      verifyAdminOrModerator,
      async (req, res) => {
        try {
          const id = req.params.id;

          if (!ObjectId.isValid(id)) {
            return res.status(400).send({ error: "Invalid product ID" });
          }

          const product = await productsCollection.findOne({
            _id: new ObjectId(id),
          });

          if (!product) {
            return res.status(404).send({ error: "Product not found" });
          }

          res.send(product);
        } catch (err) {
          console.error("Error fetching product:", err);
          res.status(500).send({ error: "Failed to fetch product" });
        }
      }
    );

    // Posting
    // users
    app.post("/users", async (req, res) => {
      const { name, email, image, role } = req.body;
      if (!name || !email || !image) {
        return res.status(400).send({ message: "Missing required fields" });
      }
      const newUser = { name, email, image, role: role || "none" };
      const result = await usersCollection.insertOne(newUser);
      res.send(result);
    });

    // Admin Posting APIs
    // category settings
    app.post("/settings/category", verifyJWT, verifyAdmin, async (req, res) => {
      const { index, name, settingFor, postedBy, modifiedBy } = req.body;
      if (!index || !name || !settingFor || !postedBy || !modifiedBy) {
        return res.status(400).send({ message: "Missing required fields" });
      }
      const newCategory = { index, name, settingFor, postedBy, modifiedBy };
      const result = await settingsCollection.insertOne(newCategory);
      res.send(result);
    });
    // banner settings
    app.post("/settings/banner", verifyJWT, verifyAdmin, async (req, res) => {
      const { index, image, settingFor, postedBy, modifiedBy } = req.body;
      if (!index || !image || !settingFor || !postedBy || !modifiedBy) {
        return res.status(400).send({ message: "Missing required fields" });
      }
      const newBanner = { index, image, settingFor, postedBy, modifiedBy };
      const result = await settingsCollection.insertOne(newBanner);
      res.send(result);
    });
    // products
    app.post(
      "/products",
      verifyJWT,
      verifyAdminOrModerator,
      async (req, res) => {
        const {
          name,
          description,
          price,
          discount,
          category,
          images,
          discountedPrice,
          postedBy,
          postedDate,
          updatedBy,
          updatedDate,
          inStock,
        } = req.body;

        // Validate required fields
        if (!name || !description || !price || !category || !images?.length) {
          return res.status(400).send({ message: "Missing required fields" });
        }

        const newProduct = {
          name,
          description,
          price: Number(price),
          discount: Number(discount) || 0,
          category,
          images, // Array of image URLs from Cloudinary
          discountedPrice: Number(discountedPrice) || Number(price),
          postedBy,
          postedDate: postedDate || new Date(),
          updatedBy: updatedBy || "none",
          updatedDate: updatedDate || "none",
          inStock,
        };

        try {
          const result = await productsCollection.insertOne(newProduct);
          res.send(result);
        } catch (error) {
          console.error("Error inserting product:", error);
          res.status(500).send({ message: "Failed to add product" });
        }
      }
    );

    // Updating
    // Admin APIs
    // Update category by id
    app.put(
      "/settings/category/:id",
      verifyJWT,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        const { index, name, modifiedBy } = req.body;

        if (!index || !name || !modifiedBy) {
          return res.status(400).send({ message: "Missing required fields" });
        }

        const filter = { _id: new ObjectId(id) };
        const updateDoc = {
          $set: { index, name, modifiedBy },
        };

        const result = await settingsCollection.updateOne(filter, updateDoc);

        if (result.modifiedCount > 0) {
          res.send({ success: true, message: "Category updated successfully" });
        } else {
          res.status(400).send({ success: false, message: "Update failed" });
        }
      }
    );
    // Update banner
    app.put(
      "/settings/banner/:id",
      verifyJWT,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        const { index, image, modifiedBy } = req.body;

        if (!index || !image || !modifiedBy) {
          return res.status(400).send({ message: "Missing required fields" });
        }

        const filter = { _id: new ObjectId(id) };
        const updateDoc = {
          $set: { index, image, modifiedBy },
        };

        const result = await settingsCollection.updateOne(filter, updateDoc);

        if (result.modifiedCount > 0) {
          res.send({ success: true, message: "Banner updated successfully" });
        } else {
          res.status(400).send({ success: false, message: "Update failed" });
        }
      }
    );
    // status of orders
    app.patch(
      "/admin/orders/:id",
      verifyJWT,
      verifyAdminOrModerator,
      async (req, res) => {
        try {
          const id = req.params.id;
          const { orderStatus, paymentStatus } = req.body;

          if (!ObjectId.isValid(id)) {
            return res.status(400).send({ error: "Invalid order ID" });
          }

          const updateDoc = { $set: {} };
          if (orderStatus)
            updateDoc.$set.orderStatus = orderStatus.toLowerCase();
          if (paymentStatus) {
            updateDoc.$set.paymentStatus = "paid";
            updateDoc.$set["paymentInfo.status"] = paymentStatus.toUpperCase();
          }

          const result = await ordersCollection.updateOne(
            { _id: new ObjectId(id) },
            updateDoc
          );

          res.send(result);
        } catch (err) {
          console.error("Error updating order:", err);
          res.status(500).send({ error: "Failed to update order" });
        }
      }
    );
    // Update Product
    app.put(
      "/admin/products/update/:id",
      verifyJWT,
      verifyAdminOrModerator,
      async (req, res) => {
        try {
          const id = req.params.id;
          if (!ObjectId.isValid(id)) {
            return res.status(400).send({ error: "Invalid product ID" });
          }

          const updatedData = req.body;
          updatedData.updatedDate = new Date();

          const result = await productsCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: updatedData }
          );

          if (result.matchedCount === 0) {
            return res.status(404).send({ error: "Product not found" });
          }

          res.send({ success: true, message: "Product updated successfully" });
        } catch (err) {
          console.error("Error updating product:", err);
          res.status(500).send({ error: "Failed to update product" });
        }
      }
    );

    // Deleting
    // Delete Settings
    app.delete("/settings/:id", verifyJWT, verifyAdmin, async (req, res) => {
      const { id } = req.params;
      try {
        const result = await settingsCollection.deleteOne({
          _id: new ObjectId(id),
        });
        if (result.deletedCount > 0) {
          res.json({ success: true, message: "Category deleted successfully" });
        } else {
          res.json({ success: false, message: "Category not found" });
        }
      } catch {
        res.status(500).json({ success: false, message: "Server error" });
      }
    });
    // delete order
    app.delete(
      "/admin/orders/delete/:id",
      verifyJWT,
      verifyAdminOrModerator,
      async (req, res) => {
        try {
          const id = req.params.id;

          if (!ObjectId.isValid(id)) {
            return res.status(400).send({ error: "Invalid order ID" });
          }

          const result = await ordersCollection.deleteOne({
            _id: new ObjectId(id),
            orderStatus: "rejected",
            "paymentInfo.status": { $ne: "VALID" }, // Only unpaid rejected orders
          });

          res.send(result);
        } catch (err) {
          console.error("Error deleting order:", err);
          res.status(500).send({ error: "Failed to delete order" });
        }
      }
    );
    // DELETE Product (Admin only)
    app.delete(
      "/admin/products/delete/:id",
      verifyJWT,
      verifyAdminOrModerator,
      async (req, res) => {
        try {
          const id = req.params.id;

          if (!ObjectId.isValid(id)) {
            return res.status(400).send({ error: "Invalid product ID" });
          }

          const result = await productsCollection.deleteOne({
            _id: new ObjectId(id),
          });

          if (result.deletedCount === 0) {
            return res.status(404).send({ error: "Product not found" });
          }

          res.send({ success: true, message: "Product deleted successfully" });
        } catch (err) {
          console.error("Error deleting product:", err);
          res.status(500).send({ error: "Failed to delete product" });
        }
      }
    );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("SKS server");
});

app.listen(port, () => {
  console.log(`SKS server listening on port ${port}`);
});
