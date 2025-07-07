import React from 'react';

const ConnectionStatus = ({ isConnected }) => (
    <div className="mobile-connection-status" style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '6px 12px',
        borderRadius: '16px',
        backgroundColor: isConnected ? '#e8f5e9' : '#ffebee',
        color: isConnected ? '#2e7d32' : '#c62828',
        fontSize: '14px',
        fontWeight: '500',
        transition: 'all 0.3s ease'
    }}>
        <div style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            backgroundColor: isConnected ? '#2e7d32' : '#c62828',
            animation: isConnected ? 'pulse 2s infinite' : 'none'
        }} />
        {isConnected ? 'Connected' : 'Disconnected'}
    </div>
);

export default ConnectionStatus; 