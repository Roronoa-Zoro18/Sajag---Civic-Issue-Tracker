require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');

const DB_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/civic_issues';

const seedAdmins = async () => {
  try {
    await mongoose.connect(DB_URI);
    console.log('Connected to MongoDB');

    const adminDetails = [
      { name: 'Admin One', email: 'admin1@city.gov', password: 'adminpassword1', role: 'admin' },
      { name: 'Admin Two', email: 'admin2@city.gov', password: 'adminpassword2', role: 'admin' },
      { name: 'Admin Three', email: 'admin3@city.gov', password: 'adminpassword3', role: 'admin' },
    ];

    for (const admin of adminDetails) {
      const exists = await User.findOne({ email: admin.email });
      if (!exists) {
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(admin.password, salt);
        await User.create({ ...admin, password: hashedPassword });
        console.log(`Created admin: ${admin.email}`);
      } else {
        console.log(`Admin already exists: ${admin.email}`);
      }
    }

    console.log('Admin seeding complete.');
    process.exit(0);
  } catch (error) {
    console.error('Error seeding admins:', error);
    process.exit(1);
  }
};

seedAdmins();
