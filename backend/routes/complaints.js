const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const { exec } = require('child_process');
const Complaint = require('../models/Complaint');
const User = require('../models/User');

// Setup multer for image upload
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

const authMiddleware = require('../middleware/authMiddleware');

// Spam Protection Middleware (10-minute cooldown)
const checkCooldown = async (req, res, next) => {
  const user = await User.findById(req.user);
  if (!user) return res.status(401).json({ error: 'User not found' });

  if (user.lastComplaintTime) {
    const timeDiff = Date.now() - new Date(user.lastComplaintTime).getTime();
    if (timeDiff < 10 * 60 * 1000) { // 10 minutes in milliseconds
      return res.status(429).json({ error: 'Please wait 10 minutes before submitting another complaint.' });
    }
  }

  req.dbUser = user;
  next();
};

const ISSUE_BASE_SCORES = {
  water_leakage: 8,
  garbage: 7,
  manhole: 5,
  pothole: 4
};

// POST route for image uploads & complaint creation
router.post('/upload', authMiddleware, checkCooldown, upload.single('image'), async (req, res) => {
  try {
    const { issueName, longitude, latitude, overrideSeverity } = req.body;

    if (!req.file) return res.status(400).json({ error: 'Image is required' });
    if (!issueName || !longitude || !latitude) return res.status(400).json({ error: 'Missing required fields: issueName, longitude, latitude' });

    const baseSeverity = ISSUE_BASE_SCORES[issueName] || 3;

    // Dynamic Severity Engine (Auto-calculation)
    // Find active requests of the *same* issue within a 50-meter radius
    const nearbyComplaints = await Complaint.find({
      issueName,
      status: { $in: ['Pending', 'In Progress'] },
      location: {
        $geoWithin: {
          $centerSphere: [
            [parseFloat(longitude), parseFloat(latitude)], 
            50 / 6378100 // 50 meters converted to radians (Earth radius in meters)
          ]
        }
      }
    });

    const nearbyCount = nearbyComplaints.length;
    let autoCalculatedSeverity = Math.min(10, baseSeverity + nearbyCount);

    const parsedSeverity = parseInt(overrideSeverity);
    const finalUserSeverity = (!isNaN(parsedSeverity) && parsedSeverity >= 1 && parsedSeverity <= 10)
      ? parsedSeverity
      : autoCalculatedSeverity;
    
    // Upvote the existing nearby complaints so they also gain severity and alert admins
    if (nearbyCount > 0) {
      const nearbyIds = nearbyComplaints.map(c => c._id);
      await Complaint.updateMany(
        { _id: { $in: nearbyIds } },
        { 
          $set: { 
            autoCalculatedSeverity: autoCalculatedSeverity,
            finalUserSeverity: autoCalculatedSeverity
          }
        }
      );
    }

    // ---------------------------------------------------------
    // AI Verification Step
    // ---------------------------------------------------------
    let aiDetectedClass = 'None';
    let aiConfidence = 0.0;
    const absoluteImagePath = path.resolve(req.file.path);

    try {
      const mlResult = await new Promise((resolve, reject) => {
        exec(`python ml_service.py "${absoluteImagePath}"`, { cwd: path.resolve(__dirname, '..') }, (error, stdout, stderr) => {
          if (error) {
            console.error('Python ML script error:', error);
            // Don't reject, just fallback to 'None' to not block upload
            resolve({ detectedClass: 'None', confidence: 0 });
            return;
          }
          try {
            // Find JSON in the output in case ultralytics printed something anyway
            const output = stdout.trim().split('\n').pop();
            const result = JSON.parse(output);
            resolve(result);
          } catch (e) {
            console.error('Failed to parse ML JSON:', e);
            resolve({ detectedClass: 'None', confidence: 0 });
          }
        });
      });

      if (!mlResult.error) {
        aiDetectedClass = mlResult.detectedClass || 'None';
        aiConfidence = mlResult.confidence || 0.0;
      }
    } catch (mlError) {
      console.error('AI Verification failed completely:', mlError);
    }

    const complaint = new Complaint({
      issueName,
      location: {
        type: 'Point',
        coordinates: [parseFloat(longitude), parseFloat(latitude)]
      },
      imageUrl: req.file.path,
      autoCalculatedSeverity,
      finalUserSeverity,
      userId: req.dbUser._id,
      aiDetectedClass,
      aiConfidence
    });

    await complaint.save();

    // Update user's last complaint time
    req.dbUser.lastComplaintTime = new Date();
    await req.dbUser.save();

    res.status(201).json({
      message: 'Complaint created successfully',
      complaint
    });

  } catch (error) {
    console.error('Error creating complaint:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET route to fetch all complaints for a specific user
router.get('/', authMiddleware, async (req, res) => {
  try {
    const complaints = await Complaint.find({ userId: req.user }).sort({ createdAt: -1 });
    res.json(complaints);
  } catch (error) {
    console.error('Error fetching complaints:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE route to remove a complaint
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const complaint = await Complaint.findOne({ _id: req.params.id, userId: req.user });
    if (!complaint) {
      return res.status(404).json({ error: 'Complaint not found or unauthorized' });
    }
    
    await Complaint.findByIdAndDelete(req.params.id);
    res.json({ message: 'Complaint deleted successfully' });
  } catch (error) {
    console.error('Error deleting complaint:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET route to fetch ALL complaints (for Public Feed and Admin Panel)
router.get('/all', authMiddleware, async (req, res) => {
  try {
    const complaints = await Complaint.find()
      .populate('userId', 'name')
      .sort({ createdAt: -1 });
    res.json(complaints);
  } catch (error) {
    console.error('Error fetching all complaints:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH route for Admin to mark as solved
router.patch('/:id/admin-resolve', authMiddleware, async (req, res) => {
  try {
    if (req.userRole !== 'admin') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const complaint = await Complaint.findByIdAndUpdate(
      req.params.id,
      { status: 'Admin Marked Solved' },
      { new: true }
    );
    if (!complaint) return res.status(404).json({ error: 'Complaint not found' });
    
    res.json({ message: 'Complaint marked as solved by admin', complaint });
  } catch (error) {
    console.error('Error in admin-resolve:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH route for User to confirm resolution
router.patch('/:id/user-resolve', authMiddleware, async (req, res) => {
  try {
    const complaint = await Complaint.findOne({ _id: req.params.id, userId: req.user });
    
    if (!complaint) {
      return res.status(404).json({ error: 'Complaint not found or unauthorized' });
    }

    if (complaint.status !== 'Admin Marked Solved') {
      return res.status(400).json({ error: 'Cannot resolve: Admin has not marked this as solved yet.' });
    }

    complaint.status = 'Resolved';
    await complaint.save();
    
    res.json({ message: 'Complaint officially resolved', complaint });
  } catch (error) {
    console.error('Error in user-resolve:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
