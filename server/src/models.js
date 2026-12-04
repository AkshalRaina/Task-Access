import mongoose from 'mongoose';

const datasetSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },// name of the dataset
    headers: [String],// column names in order
    types: [String],// t	Detected type of each column, in the same order
    rowCount: { type: Number, default: 0 },// number of rows 
    delimiter: String,//Separator that was detected	
    hasHeader: Boolean,// whether the dataset has a header
    size: Number, //File size in bytes	
    status: { type: String, enum: ['importing', 'ready'], default: 'importing' },//"importing" while rows are being saved, then "ready"	
  },
  { timestamps: true, versionKey: false },
);

// One document per CSV row. Cells are stored as arrays indexed by column:
//   s: original strings, n: numbers (number columns), d: yyyymmdd keys (date columns)
// "search" is a lowercase copy of the whole row for the global search box.
const rowSchema = new mongoose.Schema(
  {
    dataset: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset', required: true },//Which Dataset this row belongs to. It links the row to its file.
    idx: Number,//Row number in the original file (0, 1, 2…), so the original order can be restored
    s: [String],//Array of original string values, in column order ,rest null
    n: [mongoose.Schema.Types.Mixed], // numbers (number columns) ,resu null
    d: [mongoose.Schema.Types.Mixed], // yyyymmdd keys (date columns), rest null
    search: String,
  },
  { versionKey: false },
);

//Why keep a second copy for numbers and dates?
//  In a CSV, everything is text. 
//  Text comparisons go letter by letter, which gives wrong answers for numbers and dates:
// e.g  "10" < "2" because '1' comes before '2'


rowSchema.index({ dataset: 1, idx: 1 }, { unique: true }); //dataset => index of idx
//Indexing:it makes reading one file's rows fast, and it keeps row numbers unique within a file.
//1 means in sorted order.


export const Dataset = mongoose.model('Dataset', datasetSchema);// main collection
export const Row = mongoose.model('Row', rowSchema);// sub-collection
