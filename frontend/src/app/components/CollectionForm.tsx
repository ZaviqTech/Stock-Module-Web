'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { adminFetch } from '../utils/api';
import { useConfigStore } from '@/store/configStore';
import { useAuthStore } from '@/store/authStore';
import LoadingScreen, { CircularLoader } from './LoadingScreen';

export default function CollectionForm({ collectionId }: { collectionId?: string }) {
  const router = useRouter();
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';
  const API_BASE_URL = `${apiBaseUrl}/admin_panel`;

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [colName, setColName] = useState('');
  const [colSlug, setColSlug] = useState('');
  const [colDesc, setColDesc] = useState('');

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        if (collectionId) {
          const res = await adminFetch(`${API_BASE_URL}/collections/${collectionId}/`, { credentials: 'include' });
          if (res.ok) {
            const _resData = await res.json();
            const col = _resData.success !== undefined ? _resData.data : _resData;
            setColName(col.name || '');
            setColSlug(col.slug || '');
            setColDesc(col.description || '');
          }
        }
      } catch (error) {
        console.error('Failed to load collection', error);
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [API_BASE_URL, collectionId]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      toast.error('Permission denied: View only mode');
      return;
    }
    setIsSubmitting(true);
    const payload = { name: colName, slug: colSlug, description: colDesc };
    try {
      const url = collectionId ? `${API_BASE_URL}/collections/${collectionId}/` : `${API_BASE_URL}/collections/`;
      const method = collectionId ? 'PUT' : 'POST';
      const res = await adminFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        toast.success(`Collection ${collectionId ? 'updated' : 'created'} successfully!`);
        router.push('/collections');
      } else {
        const _resErr = await res.json();
        const err = _resErr.success !== undefined ? _resErr.data || _resErr.message : _resErr;
        toast.error(`Error: ${JSON.stringify(err)}`);
      }
    } catch (error) {
      console.error(error);
      toast.error('Network error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  }, [API_BASE_URL, collectionId, colName, colSlug, colDesc, router]);

  const handleCancel = useCallback(() => router.push('/collections'), [router]);
  const handleNameChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => setColName(e.target.value), []);
  const handleSlugChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => setColSlug(e.target.value), []);
  const handleDescChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => setColDesc(e.target.value), []);

  if (isLoading) {
    return (
      <div className="py-12">
        <LoadingScreen message="Loading Collection..." subMessage="Fetching collection details" fullScreen={false} size="md" color="gold" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 text-sm">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-900 mb-1">Collection Name</label>
          <input required type="text" value={colName} onChange={handleNameChange} className="w-full bg-primary shadow-sm border border-border rounded-lg p-2 text-foreground focus:border-secondary focus:ring-1 focus:ring-secondary transition-all outline-none" />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-900 mb-1">Slug</label>
          <input required type="text" value={colSlug} onChange={handleSlugChange} className="w-full bg-primary shadow-sm border border-border rounded-lg p-2 text-foreground focus:border-secondary focus:ring-1 focus:ring-secondary transition-all outline-none" />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-900 mb-1">Description (Optional)</label>
        <textarea value={colDesc} onChange={handleDescChange} className="w-full bg-primary shadow-sm border border-border rounded-lg p-2 text-foreground focus:border-secondary focus:ring-1 focus:ring-secondary transition-all outline-none h-24 resize-y" />
      </div>

      <div className="flex justify-end space-x-3 pt-4 border-t border-border">
        <button type="button" onClick={handleCancel} disabled={isSubmitting} className="px-5 py-2 bg-muted hover:bg-gray-600 text-foreground rounded-lg transition-colors disabled:opacity-50">
          Cancel
        </button>
        {canEdit ? (
          <button type="submit" disabled={isSubmitting} className="px-5 py-2 bg-secondary hover:opacity-90 text-gray-900 font-bold rounded-lg transition-all shadow-lg shadow-yellow-500/20 active:scale-95 disabled:opacity-50 flex items-center justify-center min-w-[140px]">
            {isSubmitting ? (
              <span className="flex items-center gap-2">
                <CircularLoader size="xs" color="primary" />
                <span>Saving...</span>
              </span>
            ) : (
              'Save Collection'
            )}
          </button>
        ) : (
          <div className="px-4 py-2 bg-slate-100 text-slate-500 rounded-lg text-xs font-semibold">
            View Only Mode
          </div>
        )}
      </div>
    </form>
  );
}
