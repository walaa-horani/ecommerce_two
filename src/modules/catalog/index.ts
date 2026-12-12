// Public API of the catalog module. Other code imports ONLY this file.
export {
  CatalogError,
  catalogQuerySchema,
  getFeaturedProducts,
  getProductBySlug,
  getProductsBySkus,
  listProducts,
  PAGE_SIZE,
  priceItems,
} from "./service/catalogService";
export type { CatalogQuery, PricedCart, PricedLine, Product, ProductSort } from "./service/catalogService";
