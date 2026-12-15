import { Module } from "@nestjs/common";
import { CatalogController } from "./catalog.controller.js";
import { CategoriesService } from "./categories.service.js";
import { ProductsService } from "./products.service.js";
import { SuppliersService } from "./suppliers.service.js";

@Module({
  controllers: [CatalogController],
  providers: [CategoriesService, ProductsService, SuppliersService],
})
export class CatalogModule {}
