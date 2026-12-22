import assert from 'node:assert/strict';
import { customerSearch } from '../lib/customer-search';

const shop = { id: 'test', name: 'Aqua Care', phone: '09847123456', address: 'Kochi', createdAt: '' };
for (const q of ['+91 98471 23456', ' 98471-23456 ', '  AQUA ', 'kochi', '23456', '']) {
  assert.ok(customerSearch(q)(shop));
}
assert.ok(customerSearch('purifier')(shop, 'Water purifier'));
assert.ok(customerSearch('filter')(undefined, 'Filter change'));
for (const q of ['+44 98471 23456', 'x23456', '()', '+', '9847123455']) {
  assert.equal(customerSearch(q)(shop), false);
}
