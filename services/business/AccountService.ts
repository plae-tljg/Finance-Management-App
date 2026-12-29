import { AccountRepository } from '../database/repositories/AccountRepository';
import type { Account } from '../database/schemas/Account';
import { DatabaseServiceType } from '../database/DatabaseService';
import { createServiceCache } from './serviceCache';

function createAccountService(databaseService: DatabaseServiceType) {
  const repository = new AccountRepository(databaseService);

  const getAccounts = async () => {
    return await repository.findAll();
  };

  const getActiveAccounts = async () => {
    return await repository.findActive();
  };

  const getAccountById = async (id: number) => {
    return await repository.findById(id);
  };

  const getAccountsByType = async (type: Account['type']) => {
    return await repository.findByType(type);
  };

  const createAccount = async (account: Omit<Account, 'id' | 'createdAt' | 'updatedAt'>) => {
    return await repository.create(account);
  };

  const updateAccount = async (id: number, account: Partial<Account>) => {
    return await repository.update(id, account);
  };

  const deleteAccount = async (id: number) => {
    return await repository.delete(id);
  };

  return {
    getAccounts,
    getActiveAccounts,
    getAccountById,
    getAccountsByType,
    createAccount,
    updateAccount,
    deleteAccount,
  };
}

const accountServiceCache = createServiceCache<
  ReturnType<typeof createAccountService>
>();

export function useAccountService(
  databaseService: DatabaseServiceType,
): ReturnType<typeof createAccountService> {
  return accountServiceCache(databaseService, () =>
    createAccountService(databaseService),
  );
}
