-- A token picture address, from CoinGecko token info. Null when there is none.
ALTER TABLE "tokens" ADD COLUMN "image_url" TEXT;
