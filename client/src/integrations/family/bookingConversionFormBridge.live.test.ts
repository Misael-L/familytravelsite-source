import { expect, it } from 'vitest';
import { bookingConversionContext } from './bookingConversionContextContract';
import { openingBookingConversion, prepareBookingConversion } from './bookingConversionDraft';
import { bookingConversionCommand } from './bookingConversionUnitContract';
it.skipIf(!process.env.FAMILY_CONVERSION_FORM_BRIDGE)('produces actual local API conversion originals', async () => {
  const { readFileSync, writeFileSync } = await import('node:fs');
  const input = JSON.parse(readFileSync(process.env.FAMILY_CONVERSION_FORM_BRIDGE, 'utf8')) as {
    output: string;
    cases: { context: unknown; scenario: string; operation_id: string }[];
  };
  const output = input.cases.map((item) => {
    const context = bookingConversionContext.parse(item.context),
      d = openingBookingConversion(context);
    d.reason = 'Correct the saved booking type';
    if (context.venue === null) {
      d.hotel.venue_action = 'set';
      d.hotel.venue_location_id = '';
      d.hotel.venue_address = '';
    }
    if (item.scenario === 'propose') d.publication = 'propose';
    if (item.scenario === 'detach') d.hotel.stay_action = 'unlink';
    if (item.scenario === 'manual') {
      d.visit_action = 'set';
      d.visit_id = '';
      d.hotel.venue_action = 'set';
      d.hotel.location_action = 'create_manual';
      d.hotel.location_label = 'Form generated lodging';
      d.hotel.venue_location_id = d.hotel.new_location_id;
      d.hotel.stay_action = 'create';
      d.hotel.stay_location_id = d.hotel.new_location_id;
      d.hotel.arrival_policy = 'ensure';
      d.hotel.date_kind = 'trip_days';
      d.hotel.arrival_day_id = context.days[0].id;
      d.hotel.departure_day_id = context.days[2].id;
    }
    const command = bookingConversionCommand.parse({
      format: 'family.booking-unit.v6',
      action: 'update',
      scope: context.scope,
      reservation_id: context.reservation_id,
      observation: context.observation,
      operation_id: item.operation_id,
      ...prepareBookingConversion(context, d),
    });
    return { scenario: item.scenario, command };
  });
  expect(output).toHaveLength(input.cases.length);
  writeFileSync(input.output, JSON.stringify(output));
});
