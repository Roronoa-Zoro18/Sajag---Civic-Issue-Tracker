const mongoose = require('mongoose');

const complaintSchema = new mongoose.Schema({
  issueName: {
    type: String,
    required: true
  },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      required: true
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
      required: true 
    }
  },
  imageUrl: {
    type: String,
    required: true
  },
  autoCalculatedSeverity: {
    type: Number,
    min: 1,
    max: 10,
    required: true
  },
  finalUserSeverity: {
    type: Number,
    min: 1,
    max: 10,
    required: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  status: {
    type: String,
    enum: ['Pending', 'In Progress', 'Admin Marked Solved', 'Resolved'],
    default: 'Pending'
  },
  aiDetectedClass: {
    type: String,
    default: 'None'
  },
  aiConfidence: {
    type: Number,
    default: 0
  }
}, { timestamps: true });

complaintSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('Complaint', complaintSchema);
