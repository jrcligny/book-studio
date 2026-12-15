// Server-side API of the reading module: the pure API plus the loaders that read the books tree.
export * from './index.ts';
export { bookFromReadme, compareBookWithReadme, listBooks, loadBook, loadReaderConfig } from './infrastructure/books.ts';
export { getCategories, loadBaseCategories, loadBookCategories } from './infrastructure/categories.ts';
