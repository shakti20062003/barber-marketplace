import { Controller, Get, Param, Query } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { BusinessesService } from './businesses.service.js';
import { searchBusinessesSchema, type SearchBusinessesDto } from './dto/search-businesses.dto.js';
import { availabilityQuerySchema, type AvailabilityQueryDto } from './dto/availability-query.dto.js';
import { homeServiceQuoteQuerySchema, type HomeServiceQuoteQueryDto } from './dto/home-service-quote-query.dto.js';

@Controller()
export class BusinessesController {
  constructor(private readonly businesses: BusinessesService) {}

  @Public()
  @Get('search/businesses')
  search(@Query(new ZodValidationPipe(searchBusinessesSchema)) query: SearchBusinessesDto) {
    return this.businesses.search(query);
  }

  @Public()
  @Get('businesses/:id')
  findOne(@Param('id') id: string) {
    return this.businesses.findById(id);
  }

  @Public()
  @Get('businesses/:id/availability')
  availability(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(availabilityQuerySchema)) query: AvailabilityQueryDto,
  ) {
    return this.businesses.availability(id, query);
  }

  @Public()
  @Get('staff/:id')
  findStaff(@Param('id') id: string) {
    return this.businesses.findStaffById(id);
  }

  /** Not @Public() — needs the caller's identity to confirm the address belongs to them. */
  @Get('businesses/:id/home-service-quote')
  homeServiceQuote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query(new ZodValidationPipe(homeServiceQuoteQuerySchema)) query: HomeServiceQuoteQueryDto,
  ) {
    return this.businesses.quoteHomeServiceFee(id, query.addressId, user.id);
  }
}
