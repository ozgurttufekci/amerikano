import React from 'react';
import { websocketService } from '../services/websocket';

function ConnectionOverlay({ isConnected }) {
    const handleRefresh = () => {
        window.location.reload();
    };

    if (isConnected) return null;

    return (
        <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.7)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 9999
        }}>
            <button
                onClick={handleRefresh}
                style={{
                    padding: '20px 40px',
                    fontSize: '24px',
                    backgroundColor: '#4CAF50',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
                    transition: 'transform 0.2s ease',
                    ':hover': {
                        transform: 'scale(1.05)'
                    }
                }}
            >
                Refresh to Reconnect
            </button>
        </div>
    );
}

export default ConnectionOverlay; 