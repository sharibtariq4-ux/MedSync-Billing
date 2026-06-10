// Utility functions for common operations
import apiClient from '@/lib/api';

/**
 * Make API request with error handling
 */
export const apiRequest = async (
  method,
  endpoint,
  data = null,
  headers = {}
) => {
  try {
    const config = { headers };
    const response =
      method === 'GET'
        ? await apiClient.get(endpoint, config)
        : method === 'POST'
          ? await apiClient.post(endpoint, data, config)
          : method === 'PUT'
            ? await apiClient.put(endpoint, data, config)
            : method === 'DELETE'
              ? await apiClient.delete(endpoint, config)
              : null;

    if (!response) throw new Error('Invalid HTTP method');

    return {
      success: true,
      data: response.data,
      status: response.status,
    };
  } catch (error) {
    return {
      success: false,
      error: error.response?.data?.message || error.message,
      status: error.response?.status,
    };
  }
};

/**
 * Delay execution
 */
export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Debounce function
 */
export const debounce = (func, wait) => {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
};

/**
 * Throttle function
 */
export const throttle = (func, limit) => {
  let inThrottle;
  return function (...args) {
    if (!inThrottle) {
      func.apply(this, args);
      inThrottle = true;
      setTimeout(() => (inThrottle = false), limit);
    }
  };
};

/**
 * Deep clone object
 */
export const deepClone = (obj) => {
  return JSON.parse(JSON.stringify(obj));
};

/**
 * Check if object is empty
 */
export const isEmpty = (obj) => {
  return Object.keys(obj).length === 0;
};

/**
 * Merge objects
 */
export const mergeObjects = (target, source) => {
  return { ...target, ...source };
};

/**
 * Filter object by keys
 */
export const filterByKeys = (obj, keys) => {
  return keys.reduce((result, key) => {
    if (key in obj) {
      result[key] = obj[key];
    }
    return result;
  }, {});
};

/**
 * Sort array of objects by property
 */
export const sortBy = (arr, property, order = 'asc') => {
  const sorted = [...arr].sort((a, b) => {
    if (a[property] < b[property]) return order === 'asc' ? -1 : 1;
    if (a[property] > b[property]) return order === 'asc' ? 1 : -1;
    return 0;
  });
  return sorted;
};

/**
 * Group array by property
 */
export const groupBy = (arr, property) => {
  return arr.reduce((result, obj) => {
    const key = obj[property];
    if (!result[key]) {
      result[key] = [];
    }
    result[key].push(obj);
    return result;
  }, {});
};

/**
 * Filter array by multiple criteria
 */
export const filterByMultiple = (arr, criteria) => {
  return arr.filter((item) =>
    Object.entries(criteria).every(([key, value]) => {
      if (Array.isArray(value)) {
        return value.includes(item[key]);
      }
      return item[key] === value;
    })
  );
};

/**
 * Check if value exists in array
 */
export const includes = (arr, value) => {
  return arr.includes(value);
};

/**
 * Remove duplicates from array
 */
export const removeDuplicates = (arr, property = null) => {
  if (property) {
    return arr.reduce((result, current) => {
      if (!result.find((item) => item[property] === current[property])) {
        result.push(current);
      }
      return result;
    }, []);
  }
  return [...new Set(arr)];
};

/**
 * Flatten nested array
 */
export const flattenArray = (arr) => {
  return arr.reduce((flat, item) => {
    if (Array.isArray(item)) {
      flat.push(...flattenArray(item));
    } else {
      flat.push(item);
    }
    return flat;
  }, []);
};

/**
 * Get random item from array
 */
export const getRandomItem = (arr) => {
  return arr[Math.floor(Math.random() * arr.length)];
};

/**
 * Shuffle array
 */
export const shuffleArray = (arr) => {
  const shuffled = [...arr];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

/**
 * Paginate array
 */
export const paginate = (arr, page = 1, pageSize = 10) => {
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  return {
    data: arr.slice(start, end),
    total: arr.length,
    page,
    pageSize,
    totalPages: Math.ceil(arr.length / pageSize),
  };
};

/**
 * Search in array
 */
export const searchArray = (arr, keyword, searchFields = []) => {
  const lowerKeyword = keyword.toLowerCase();
  return arr.filter((item) =>
    searchFields.some((field) =>
      String(item[field]).toLowerCase().includes(lowerKeyword)
    )
  );
};

/**
 * Copy to clipboard
 */
export const copyToClipboard = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return { success: true };
  } catch (error) {
    return { success: false, error };
  }
};

/**
 * Parse CSV
 */
export const parseCSV = (csvText) => {
  const rows = csvText.split('\n').filter((row) => row.trim());
  const headers = rows[0].split(',').map((h) => h.trim());
  return rows.slice(1).map((row) => {
    const values = row.split(',').map((v) => v.trim());
    return headers.reduce((obj, header, i) => {
      obj[header] = values[i];
      return obj;
    }, {});
  });
};

/**
 * Export to CSV
 */
export const exportToCSV = (data, filename = 'export.csv') => {
  if (!data || data.length === 0) return;

  const headers = Object.keys(data[0]);
  const csvContent = [
    headers.join(','),
    ...data.map((row) => headers.map((header) => `"${row[header]}"`).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
};
