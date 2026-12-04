import mongoose from 'mongoose';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 5050);
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/csv_viewer';

try {
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
} catch (err) {
  console.error(`Could not connect to MongoDB at ${MONGODB_URI}.`);
  console.error('Start it with "npm run db" (needs Docker running), or set MONGODB_URI in server/.env.');
  console.error(err.message);
  process.exit(1);
}

// Remove datasets left half-imported by a crash.
const { Dataset, Row } = await import('./models.js');
const stale = await Dataset.find({ status: 'importing' }, { _id: 1 }).lean();
// Mongoose wraps every result in a full document object,.lean() tells Mongoose to skip all that and return plain JavaScript objects, exactly as MongoDB sent them:

if (stale.length) {
  const ids = stale.map((d) => d._id);
  await Row.deleteMany({ dataset: { $in: ids } });
  await Dataset.deleteMany({ _id: { $in: ids } });
}
//Each upload happens in steps (in routes.js, the POST /datasets route):
// if the server process dies mid-upload
//The database is then left with a Dataset stuck at importing and only some of its rows
// So it's deleted: its rows first, then the Dataset document. That keeps the database consistent

createApp().listen(PORT, () => console.log(`API listening on http://localhost:${PORT}`));

