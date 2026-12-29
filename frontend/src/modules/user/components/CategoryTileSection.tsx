import { motion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";

interface CategoryTile {
  id: string;
  name: string;
  productImages?: (string | undefined)[];
  image?: string; // Support single image property
  productCount?: number;
  categoryId?: string;
  subcategoryId?: string;
  productId?: string;
  sellerId?: string;
  bgColor?: string;
  slug?: string;
  type?: "subcategory" | "product" | "category" | "shop" | "seller";
}

interface CategoryTileSectionProps {
  title: string;
  tiles: CategoryTile[];
  columns?: 2 | 3 | 4 | 6 | 8; // Support all column options
  showProductCount?: boolean; // Show product count only for bestsellers
}

const isProductLikeTile = (tile: CategoryTile) => {
  const t = tile as any;
  return (
    tile.type === "product" ||
    !!tile.productId ||
    (typeof t.price === "number" || typeof t.mrp === "number" || typeof t.pack === "string")
  );
};

const normalizeId = (value?: string) => {
  if (!value) return "";
  const normalized = String(value).trim();
  const lowered = normalized.toLowerCase();
  if (!normalized || lowered === "undefined" || lowered === "null") return "";
  return normalized;
};

export default function CategoryTileSection({
  title,
  tiles,
  columns = 4,
  showProductCount = false,
}: CategoryTileSectionProps) {
  const navigate = useNavigate();

  const handleTileClick = (tile: CategoryTile) => {
    const tileId = normalizeId(tile.id);
    const productId = normalizeId(tile.productId) || tileId;
    const categoryId = normalizeId(tile.categoryId);
    const subcategoryId = normalizeId(tile.subcategoryId) || tileId;
    const slug = normalizeId(tile.slug);
    const sellerId = normalizeId((tile as any).sellerId);

    if (isProductLikeTile(tile)) {
      if (productId) {
        navigate(`/product/${productId}`);
      }
      return;
    }
    if (tile.subcategoryId || tile.type === "subcategory") {
      // Navigate to subcategory page or category with subcategory filter
      if (categoryId) {
        navigate(`/category/${categoryId}?subcategory=${subcategoryId}`);
      } else if (slug) {
        navigate(`/category/${slug}`);
      } else {
        navigate(`/category/subcategory/${subcategoryId}`);
      }
      return;
    }
    if (tile.type === "shop" || tile.type === "seller" || (tile as any).sellerId) {
      navigate(`/store/${categoryId || sellerId || tileId}`);
      return;
    }
    if (tile.type === "category") {
      navigate(`/category/${slug || categoryId || tileId}`);
      return;
    }
    if (categoryId) {
      navigate(`/category/${categoryId}`);
      return;
    }
    if (productId) {
      navigate(`/product/${productId}`);
      return;
    }
    // Otherwise just log for now
    console.log("Clicked tile", tile.id);
  };

  // Dynamic grid classes based on column count
  const getGridCols = () => {
    switch (columns) {
      case 2:
        return "grid-cols-2";
      case 3:
        return "grid-cols-3";
      case 4:
        return "grid-cols-4";
      case 6:
        return "grid-cols-6";
      case 8:
        return "grid-cols-8";
      default:
        return "grid-cols-4";
    }
  };

  const gridCols = getGridCols();
  const gapClass = columns >= 6 ? "gap-1.5 md:gap-2.5" : "gap-2.5 md:gap-4";

  return (
    <div className="mb-6 md:mb-8 mt-0 overflow-visible">
      <h2 className="text-lg md:text-2xl font-semibold text-neutral-900 mb-3 md:mb-6 px-4 md:px-6 lg:px-8 tracking-tight">
        {title}
      </h2>
      <div className="px-4 md:px-6 lg:px-8 overflow-visible">
        <div className={`grid ${gridCols} ${gapClass} overflow-visible auto-rows-fr`}>
          {tiles.map((tile) => {
            const tileId = normalizeId(tile.id);
            const productId = normalizeId(tile.productId) || tileId;
            const categoryId = normalizeId(tile.categoryId);
            const subcategoryId = normalizeId(tile.subcategoryId) || tileId;
            const slug = normalizeId(tile.slug);
            const sellerId = normalizeId((tile as any).sellerId);

            // Prioritize the main image (logo/banner) if available, otherwise fallback to product grid
            const images = tile.image
              ? [tile.image]
              : (tile.productImages && tile.productImages.length > 0 ? tile.productImages : []);

            const hasImages = images.length > 0 && images.some(img => !!img);

            const isShopOrSeller = tile.type === "shop" || tile.type === "seller" || (tile as any).sellerId;

            return (
              <motion.div
                key={tile.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="flex flex-col">
                <Link
                  to={
                    tile.subcategoryId || tile.type === "subcategory"
                      ? categoryId
                        ? `/category/${categoryId}?subcategory=${subcategoryId}`
                        : slug
                          ? `/category/${slug}`
                          : `/category/subcategory/${subcategoryId}`
                      : isProductLikeTile(tile)
                        ? `/product/${productId}`
                        : isShopOrSeller
                          ? `/store/${categoryId || sellerId || tileId}`
                          : tile.type === "category"
                            ? slug
                              ? `/category/${slug}`
                              : categoryId
                                ? `/category/${categoryId}`
                                : "#"
                            : categoryId
                              ? `/category/${categoryId}`
                              : "#"
                  }
                  onClick={(e) => {
                    if (
                      !tile.categoryId &&
                      !tile.productId &&
                      !tile.subcategoryId &&
                      !(tile as any).sellerId
                    ) {
                      e.preventDefault();
                      handleTileClick(tile);
                    }
                  }}
                  className={`block bg-white rounded-xl shadow-sm border border-neutral-200 hover:shadow-md transition-shadow h-full ${showProductCount ? "px-2.5" : "px-1.5"
                    }`}>
                  {/* Image - Single image for non-bestsellers, 2x2 grid for bestsellers */}
                  <div
                    className={`w-full rounded-lg overflow-hidden ${showProductCount ? "h-32 md:h-36 mb-2" : "aspect-square"
                      } ${tile.bgColor || "bg-cyan-50"}`}>
                    {hasImages ? (
                      showProductCount ? (
                        // Bestsellers: 2x2 grid
                        <div className="w-full h-full grid grid-cols-2 gap-0.5 p-0.5">
                          {images.slice(0, 4).map((img, idx) =>
                            img ? (
                              <img
                                key={idx}
                                src={img}
                                alt=""
                                className="w-full h-full object-contain bg-white rounded-sm"
                                onError={(e) => {
                                  // Hide broken image
                                  const target = e.target as HTMLImageElement;
                                  target.style.display = 'none';
                                }}
                              />
                            ) : (
                              <div
                                key={idx}
                                className="w-full h-full bg-neutral-200 rounded-sm flex items-center justify-center text-xs text-neutral-400">
                                {idx + 1}
                              </div>
                            )
                          )}
                        </div>
                      ) : (
                        // Other sections: Single image - use contain to show full image without cropping
                        <img
                          src={images[0]}
                          alt={tile.name}
                          className="w-full h-full object-contain rounded-lg"
                          onError={(e) => {
                            // Hide broken image and show fallback
                            const target = e.target as HTMLImageElement;
                            target.style.display = 'none';
                            const parent = target.parentElement;
                            if (parent) {
                              parent.innerHTML = `<div class="w-full h-full flex items-center justify-center text-3xl text-neutral-300">${tile.name.charAt(0)}</div>`;
                            }
                          }}
                        />
                      )
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-3xl text-neutral-300">
                        {tile.name.charAt(0)}
                      </div>
                    )}
                  </div>

                  {/* Product count - shown first (only for bestsellers) */}
                  {showProductCount && tile.productCount && (
                    <div className="mb-1.5 flex justify-center">
                      <span className="inline-block bg-neutral-100 text-neutral-600 text-[10px] font-medium px-2 py-0.5 rounded-full leading-tight">
                        +{tile.productCount} more
                      </span>
                    </div>
                  )}

                  {/* Tile name - inside card only for bestsellers */}
                  {showProductCount && (
                    <div className="text-[11px] font-semibold text-neutral-900 line-clamp-2 leading-tight text-center w-full block">
                      {tile.name}
                    </div>
                  )}
                </Link>

                {/* Category name - outside card for non-bestsellers */}
                {!showProductCount && (
                  <div className="mt-1.5 text-center">
                    <span className="text-xs font-semibold text-neutral-900 line-clamp-2 leading-tight">
                      {tile.name}
                    </span>
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
