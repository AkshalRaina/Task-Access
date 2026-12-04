import mongoose from 'mongoose';

const datasetSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    headers: [String],
    types: [String],
    rowCount: { type: Number, default: 0 },
    delimiter: String,
    hasHeader: Boolean,
    size: Number,
    status: { type: String, enum: ['importing', 'ready'], default: 'importing' },
  },
  { timestamps: true, versionKey: false },
);

// One document per CSV row. Cells are stored as arrays indexed by column:
//   s: original strings, n: numbers (number columns), d: yyyymmdd keys (date columns)
// "search" is a lowercase copy of the whole row for the global search box.
const rowSchema = new mongoose.Schema(
  {
    dataset: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset', required: true },
    idx: Number,
    s: [String],
    n: [mongoose.Schema.Types.Mixed],
    d: [mongoose.Schema.Types.Mixed],
    search: String,
  },
  { versionKey: false },
);
rowSchema.index({ dataset: 1, idx: 1 }, { unique: true });

export const Dataset = mongoose.model('Dataset', datasetSchema);
export const Row = mongoose.model('Row', rowSchema);
